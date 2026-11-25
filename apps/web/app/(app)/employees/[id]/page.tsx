'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, UserMinus } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import * as React from 'react';
import { AddressesAndContacts } from '@/components/employees/addresses-contacts';
import { DocumentsPanel } from '@/components/employees/documents-panel';
import { TerminateDialog } from '@/components/employees/terminate-dialog';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { EmptyState, ErrorState, PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { EmployeeDetail, HistoryEntry } from '@/lib/types';
import { formatDate, formatDateTime, humanize } from '@/lib/utils';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="col-span-2 break-words">{children || '-'}</dd>
    </div>
  );
}

/** Before/after of the fields that changed, as short text. */
function changeSummary(h: HistoryEntry): string {
  const before = (h.before ?? {}) as Record<string, unknown>;
  const after = (h.after ?? {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const parts = keys.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k])).map((k) => `${humanize(k)}: ${before[k] ?? '-'} -> ${after[k] ?? '-'}`);
  return parts.join('; ') || '-';
}

function History({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['employee', id, 'history'], queryFn: async () => (await api.get<HistoryEntry[]>(`/employees/${id}/history`)).data });
  if (q.isPending) return <PageSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.length === 0) return <EmptyState title="No history yet" />;
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[36rem] text-sm">
          <caption className="sr-only">Employment history</caption>
          <thead><tr className="border-b border-border text-left text-xs uppercase text-muted-foreground"><th scope="col" className="px-4 py-2">Effective</th><th scope="col" className="px-4 py-2">Change</th><th scope="col" className="px-4 py-2">Details</th><th scope="col" className="px-4 py-2">Recorded</th></tr></thead>
          <tbody>
            {[...q.data].reverse().map((h, i) => (
              <tr key={i} className="border-b border-border last:border-0">
                <td className="px-4 py-2 whitespace-nowrap">{formatDate(h.effectiveDate)}</td>
                <td className="px-4 py-2">{humanize(h.changeType)}</td>
                <td className="px-4 py-2 text-muted-foreground">{changeSummary(h)}</td>
                <td className="px-4 py-2 whitespace-nowrap text-muted-foreground">{formatDateTime(h.recordedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function Detail() {
  const { id } = useParams<{ id: string }>();
  const { can } = useSession();
  const qc = useQueryClient();
  const [tab, setTab] = React.useState('overview');
  const [terminating, setTerminating] = React.useState(false);
  const q = useQuery({ queryKey: ['employee', id], queryFn: async () => (await api.get<EmployeeDetail>(`/employees/${id}`)).data });

  if (q.isPending) return <PageSkeleton />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const e = q.data;
  const live = e.status === 'active' || e.status === 'suspended';

  return (
    <>
      <PageHeader
        title={e.fullName}
        description={`${e.employeeNo} | ${e.designation.name}, ${e.department.name}`}
        actions={
          <>
            <StatusBadge status={e.status} />
            {can('employees.update') ? <Link href={`/employees/${e.id}/edit`} className={buttonVariants({ variant: 'secondary' })}><Pencil className="h-4 w-4" aria-hidden="true" /> Edit</Link> : null}
            {can('employees.terminate') && live ? <Button variant="destructive" onClick={() => setTerminating(true)}><UserMinus className="h-4 w-4" aria-hidden="true" /> End employment</Button> : null}
          </>
        }
      />
      <Tabs label="Employee sections" value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'contacts', label: 'Addresses & contacts' }, { id: 'history', label: 'History' }, { id: 'documents', label: 'Documents' }]} />
      {tab === 'overview' ? (
        <div {...panelProps('overview')} className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Personal</CardTitle></CardHeader>
            <CardContent><dl className="divide-y divide-border">
              <Row label="Preferred name">{e.preferredName}</Row>
              <Row label="Date of birth">{formatDate(e.dateOfBirth)}</Row>
              <Row label="Gender">{e.gender ? humanize(e.gender) : null}</Row>
              <Row label="Marital status">{e.maritalStatus ? humanize(e.maritalStatus) : null}</Row>
              <Row label="National ID">{e.nationalId ?? e.nationalIdMasked}</Row>
              <Row label="Phone">{e.phone}</Row>
              <Row label="Personal email">{e.personalEmail}</Row>
              <Row label="Work email">{e.workEmail}</Row>
            </dl></CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Employment</CardTitle></CardHeader>
            <CardContent><dl className="divide-y divide-border">
              <Row label="Department">{e.department.name}</Row>
              <Row label="Team">{e.team?.name}</Row>
              <Row label="Designation">{e.designation.name}</Row>
              <Row label="Branch">{e.branch.name}</Row>
              <Row label="Reports to">{e.manager ? <Link className="text-primary hover:underline" href={`/employees/${e.manager.id}`}>{e.manager.fullName} ({e.manager.employeeNo})</Link> : null}</Row>
              <Row label="Type">{humanize(e.employmentType)}</Row>
              <Row label="Hired">{formatDate(e.hireDate)}</Row>
              <Row label="Confirmed">{e.confirmationDate ? formatDate(e.confirmationDate) : null}</Row>
              <Row label="Login">{e.hasLogin ? 'Has a login' : 'No login'}</Row>
              {e.terminationDate ? <Row label="Left">{formatDate(e.terminationDate)} {e.terminationReason ? `(${e.terminationReason})` : ''}</Row> : null}
            </dl></CardContent>
          </Card>
        </div>
      ) : null}
      {tab === 'contacts' ? (
        <div {...panelProps('contacts')}>
          <AddressesAndContacts base={`/employees/${e.id}`} addresses={e.addresses} contacts={e.emergencyContacts} canEdit={can('employees.update')} canRemoveAddress onChanged={() => void qc.invalidateQueries({ queryKey: ['employee', id] })} />
        </div>
      ) : null}
      {tab === 'history' ? <div {...panelProps('history')}><History id={e.id} /></div> : null}
      {tab === 'documents' ? <div {...panelProps('documents')}><DocumentsPanel employeeId={e.id} canUpload={can('employees.update')} /></div> : null}
      {terminating ? <TerminateDialog employee={e} open={terminating} onOpenChange={setTerminating} /> : null}
    </>
  );
}

export default function EmployeeDetailPage() {
  return (
    <RequirePermission anyOf={['employees.view']}>
      <Detail />
    </RequirePermission>
  );
}
