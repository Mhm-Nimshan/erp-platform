'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, Plus, Power, RotateCcw, Send, Trash2, AlertCircle } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDateTime, todayIso } from '@/lib/utils';
import {
  FINANCE_EVENT_TYPES,
  formatMoney,
  formatScaled4,
  parseScaled4,
  type GlAccount,
  type JournalEntry,
  type PostingFailure,
  type PostingRule,
  type PostingRuleLine,
} from './types';

interface DraftLine {
  key: string;
  accountId: string;
  debit: string;
  credit: string;
  memo: string;
}

interface RuleLineForm {
  key: string;
  side: 'debit' | 'credit';
  accountCode: string;
  amountField: string;
  memo: string;
  /** Payload field holding the branch id to tag the journal line with (e.g. fromBranchId). */
  branchField?: string;
  /** Skip the line when its amount is zero or missing. */
  optional?: boolean;
}

/**
 * Line layouts for inter-branch transfer events; the user still picks the GL accounts.
 * Uses an "Inter-branch current account" that nets to zero across branches once a transfer is received.
 */
const RULE_TEMPLATES: Record<string, { name: string; description: string; lines: Omit<RuleLineForm, 'key' | 'accountCode'>[] }> = {
  'branch_transfer.dispatched': {
    name: 'Inter-branch transfer — dispatch (source branch)',
    description: 'Transfer {transferNo} dispatched',
    lines: [
      { side: 'debit', amountField: 'totalTransferValue', branchField: 'fromBranchId', memo: 'Inter-branch current account' },
      { side: 'debit', amountField: 'marginLoss', branchField: 'fromBranchId', optional: true, memo: 'Inter-branch transfer loss' },
      { side: 'credit', amountField: 'totalCost', branchField: 'fromBranchId', memo: 'Inventory' },
      { side: 'credit', amountField: 'marginGain', branchField: 'fromBranchId', optional: true, memo: 'Inter-branch margin income' },
    ],
  },
  'branch_transfer.received': {
    name: 'Inter-branch transfer — receive (destination branch)',
    description: 'Transfer {transferNo} received',
    lines: [
      { side: 'debit', amountField: 'totalTransferValue', branchField: 'toBranchId', memo: 'Inventory' },
      { side: 'credit', amountField: 'totalTransferValue', branchField: 'toBranchId', memo: 'Inter-branch current account' },
    ],
  },
};

function makeKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
}

export function JournalsPostingTab() {
  const { can } = useSession();
  const toast = useToast();
  const qc = useQueryClient();

  const canView = can('accounting.reports.view');
  const canCreateJournal = can('accounting.journals.create');
  const canPostJournal = can('accounting.journals.post');
  const canReverseJournal = can('accounting.journals.reverse');
  const canManageConfig = can('accounting.config.manage');

  // --- Journals list
  const [jQuery, setJQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-entryDate' });
  const [jStatus, setJStatus] = React.useState('');
  const [jFrom, setJFrom] = React.useState('');
  const [jTo, setJTo] = React.useState('');
  const [jSearch, setJSearch] = React.useState('');

  const journalsQ = useQuery({
    queryKey: ['finance', 'journals', jQuery, jStatus, jFrom, jTo, jSearch],
    enabled: canView,
    queryFn: () =>
      listOf<JournalEntry>('/finance/journals', {
        page: jQuery.page,
        pageSize: jQuery.pageSize,
        sort: jQuery.sort,
        status: jStatus || undefined,
        from: jFrom || undefined,
        to: jTo || undefined,
        q: jSearch.trim() || undefined,
      }),
  });

  const postableAccountsQ = useQuery({
    queryKey: ['finance', 'accounts', 'postable'],
    enabled: canView,
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 100, isPostable: 'true', sort: 'code' })).items,
  });

  // --- Journal View Dialog
  const [viewingJournal, setViewingJournal] = React.useState<JournalEntry | null>(null);

  // --- Create Journal Draft Dialog
  const [createOpen, setCreateOpen] = React.useState(false);
  const [entryDate, setEntryDate] = React.useState(todayIso());
  const [description, setDescription] = React.useState('');
  const [lines, setLines] = React.useState<DraftLine[]>(() => [
    { key: makeKey(), accountId: '', debit: '0', credit: '0', memo: '' },
    { key: makeKey(), accountId: '', debit: '0', credit: '0', memo: '' },
  ]);
  const [jError, setJError] = React.useState<string | null>(null);

  const resetJournalForm = () => {
    setEntryDate(todayIso());
    setDescription('');
    setLines([
      { key: makeKey(), accountId: '', debit: '0', credit: '0', memo: '' },
      { key: makeKey(), accountId: '', debit: '0', credit: '0', memo: '' },
    ]);
    setJError(null);
  };

  const balanceCheck = React.useMemo(() => {
    let totalDr = 0n;
    let totalCr = 0n;
    let validLines = true;
    for (const l of lines) {
      const dr = parseScaled4(l.debit);
      const cr = parseScaled4(l.credit);
      if (dr === null || cr === null) {
        validLines = false;
        continue;
      }
      if (!((dr > 0n && cr === 0n) || (cr > 0n && dr === 0n))) {
        validLines = false;
      }
      totalDr += dr;
      totalCr += cr;
    }
    const diff = totalDr - totalCr;
    const isBalanced = validLines && lines.length >= 2 && totalDr > 0n && diff === 0n;
    return { totalDr, totalCr, diff, isBalanced, validLines };
  }, [lines]);

  const createJournalMut = useMutation({
    mutationFn: () =>
      api.post<JournalEntry>('/finance/journals', {
        entryDate,
        description: description.trim(),
        lines: lines.map((l) => ({
          accountId: l.accountId,
          debit: l.debit.trim() || '0',
          credit: l.credit.trim() || '0',
          memo: l.memo.trim() || null,
        })),
      }),
    onSuccess: async () => {
      toast.success('Journal draft created');
      setCreateOpen(false);
      resetJournalForm();
      await qc.invalidateQueries({ queryKey: ['finance', 'journals'] });
    },
    onError: (e) => setJError(errorMessage(e)),
  });

  // --- Post / Reverse / Delete Journal
  const [postTarget, setPostTarget] = React.useState<JournalEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<JournalEntry | null>(null);
  const [reverseTarget, setReverseTarget] = React.useState<JournalEntry | null>(null);
  const [revDate, setRevDate] = React.useState(todayIso());
  const [revDesc, setRevDesc] = React.useState('');
  const [revError, setRevError] = React.useState<string | null>(null);

  const postJournalMut = useMutation({
    mutationFn: (j: JournalEntry) => api.post<JournalEntry>(`/finance/journals/${j.id}/post`, { version: j.version }),
    onSuccess: async (res) => {
      toast.success(`Journal ${res.data.entryNo ?? ''} posted`);
      setPostTarget(null);
      setViewingJournal((cur) => (cur?.id === res.data.id ? res.data : cur));
      await qc.invalidateQueries({ queryKey: ['finance', 'journals'] });
    },
    onError: (e) => {
      toast.error(e);
      setPostTarget(null);
    },
  });

  const deleteJournalMut = useMutation({
    mutationFn: (j: JournalEntry) => api.delete(`/finance/journals/${j.id}`),
    onSuccess: async () => {
      toast.success('Journal draft deleted');
      setDeleteTarget(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'journals'] });
    },
    onError: (e) => {
      toast.error(e);
      setDeleteTarget(null);
    },
  });

  const reverseJournalMut = useMutation({
    mutationFn: () =>
      api.post<JournalEntry>(`/finance/journals/${reverseTarget!.id}/reverse`, {
        reversalDate: revDate || undefined,
        description: revDesc.trim() || undefined,
      }),
    onSuccess: async (res) => {
      toast.success(`Reversal journal ${res.data.entryNo ?? ''} posted`);
      setReverseTarget(null);
      setRevError(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'journals'] });
    },
    onError: (e) => setRevError(errorMessage(e)),
  });

  // --- Posting Rules
  const [rulesQuery, setRulesQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: 'eventType' });
  const rulesQ = useQuery({
    queryKey: ['finance', 'posting-rules', rulesQuery],
    enabled: canView,
    queryFn: () => listOf<PostingRule>('/finance/posting-rules', { page: rulesQuery.page, pageSize: rulesQuery.pageSize, sort: rulesQuery.sort }),
  });

  const [ruleOpen, setRuleOpen] = React.useState(false);
  const [ruleEvent, setRuleEvent] = React.useState<string>(FINANCE_EVENT_TYPES[0]);
  const [ruleName, setRuleName] = React.useState('');
  const [ruleDescTpl, setRuleDescTpl] = React.useState('');
  const [ruleActivate, setRuleActivate] = React.useState(true);
  const [ruleLines, setRuleLines] = React.useState<RuleLineForm[]>(() => [
    { key: makeKey(), side: 'debit', accountCode: '', amountField: 'totalAmount', memo: '' },
    { key: makeKey(), side: 'credit', accountCode: '', amountField: 'totalAmount', memo: '' },
  ]);
  const [ruleError, setRuleError] = React.useState<string | null>(null);

  const createRuleMut = useMutation({
    mutationFn: () => {
      const mappingLines: PostingRuleLine[] = ruleLines.map((rl) => ({
        side: rl.side,
        accountCode: rl.accountCode.trim(),
        amountField: rl.amountField.trim(),
        memo: rl.memo.trim() || undefined,
        branchField: rl.branchField?.trim() || undefined,
        optional: rl.optional || undefined,
      }));
      return api.post<PostingRule>('/finance/posting-rules', {
        eventType: ruleEvent,
        name: ruleName.trim(),
        activate: ruleActivate,
        mapping: {
          description: ruleDescTpl.trim() || undefined,
          lines: mappingLines,
        },
      });
    },
    onSuccess: async () => {
      toast.success('Posting rule version created');
      setRuleOpen(false);
      setRuleName('');
      setRuleDescTpl('');
      setRuleError(null);
      await qc.invalidateQueries({ queryKey: ['finance', 'posting-rules'] });
    },
    onError: (e) => setRuleError(errorMessage(e)),
  });

  const toggleRuleMut = useMutation({
    mutationFn: (r: PostingRule) =>
      api.post<PostingRule>(`/finance/posting-rules/${r.id}/${r.isActive ? 'deactivate' : 'activate'}`),
    onSuccess: async (res) => {
      toast.success(res.data.isActive ? 'Posting rule activated' : 'Posting rule deactivated');
      await qc.invalidateQueries({ queryKey: ['finance', 'posting-rules'] });
    },
    onError: toast.error,
  });

  // --- Posting Failures
  const [failQuery, setFailQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const [failStatus, setFailStatus] = React.useState<string>('open');
  const failuresQ = useQuery({
    queryKey: ['finance', 'posting-failures', failQuery, failStatus],
    enabled: canView,
    queryFn: () =>
      listOf<PostingFailure>('/finance/posting-failures', {
        page: failQuery.page,
        pageSize: failQuery.pageSize,
        sort: failQuery.sort,
        status: failStatus || undefined,
      }),
  });

  const retryFailureMut = useMutation({
    mutationFn: (id: string) => api.post(`/finance/posting-failures/${id}/retry`),
    onSuccess: async () => {
      toast.success('Posting failure retried and resolved');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['finance', 'posting-failures'] }),
        qc.invalidateQueries({ queryKey: ['finance', 'journals'] }),
      ]);
    },
    onError: toast.error,
  });

  const journalColumns: Column<JournalEntry>[] = [
    {
      key: 'entryNo',
      header: 'Entry #',
      sortKey: 'entryNo',
      cell: (j) => <span className="font-mono font-medium">{j.entryNo ?? 'DRAFT'}</span>,
    },
    { key: 'entryDate', header: 'Date', sortKey: 'entryDate', cell: (j) => <span className="tabular-nums">{formatDate(j.entryDate)}</span> },
    {
      key: 'description',
      header: 'Description',
      cell: (j) => (
        <div>
          <p className="font-medium">{j.description}</p>
          <p className="text-xs text-muted-foreground">
            {j.periodName}
            {j.sourceType ? ` · ${j.sourceType}` : ''}
          </p>
        </div>
      ),
    },
    { key: 'totalDebit', header: 'Debit', className: 'text-right tabular-nums', cell: (j) => formatMoney(j.totalDebit) },
    { key: 'totalCredit', header: 'Credit', className: 'text-right tabular-nums', cell: (j) => formatMoney(j.totalCredit) },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (j) => <StatusBadge status={j.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (j) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" onClick={() => setViewingJournal(j)} aria-label="View lines">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          {j.status === 'draft' && canPostJournal ? (
            <Button variant="secondary" size="sm" onClick={() => setPostTarget(j)}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Post
            </Button>
          ) : null}
          {j.status === 'draft' && canCreateJournal ? (
            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(j)} aria-label="Delete draft">
              <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            </Button>
          ) : null}
          {j.status === 'posted' && canReverseJournal ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setReverseTarget(j);
                setRevDate(todayIso());
                setRevDesc(`Reversal of ${j.entryNo ?? j.id}`);
                setRevError(null);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reverse
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const ruleColumns: Column<PostingRule>[] = [
    { key: 'eventType', header: 'Event', sortKey: 'eventType', cell: (r) => <span className="font-mono text-xs">{r.eventType}</span> },
    { key: 'version', header: 'Ver', sortKey: 'version', cell: (r) => <Badge tone="neutral">v{r.version}</Badge> },
    { key: 'name', header: 'Rule name', sortKey: 'name', cell: (r) => r.name },
    {
      key: 'lines',
      header: 'Mapping',
      cell: (r) => (
        <span className="text-xs text-muted-foreground">
          {r.mapping.lines.map((l) => `${l.side.toUpperCase()} ${l.accountCode ?? l.accountField ?? 'acct'}(${l.amountField})`).join(' · ')}
        </span>
      ),
    },
    { key: 'status', header: 'State', cell: (r) => <StatusBadge status={r.isActive ? 'active' : 'inactive'} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (r) =>
        canManageConfig ? (
          <Button variant="secondary" size="sm" loading={toggleRuleMut.isPending} onClick={() => toggleRuleMut.mutate(r)}>
            <Power className="h-3.5 w-3.5" aria-hidden="true" />
            {r.isActive ? 'Deactivate' : 'Activate'}
          </Button>
        ) : null,
    },
  ];

  const failureColumns: Column<PostingFailure>[] = [
    { key: 'eventType', header: 'Event', sortKey: 'eventType', cell: (f) => <span className="font-mono text-xs">{f.eventType}</span> },
    {
      key: 'error',
      header: 'Error',
      cell: (f) => (
        <div>
          <p className="font-mono text-xs text-destructive">{f.errorCode}</p>
          <p className="text-xs text-muted-foreground">{f.errorMessage}</p>
        </div>
      ),
    },
    { key: 'attempts', header: 'Attempts', sortKey: 'attempts', cell: (f) => <span className="tabular-nums">{f.attempts}</span> },
    { key: 'lastAttemptAt', header: 'Last attempt', sortKey: 'lastAttemptAt', cell: (f) => formatDateTime(f.lastAttemptAt) },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (f) => <StatusBadge status={f.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (f) =>
        f.status === 'open' && canPostJournal ? (
          <Button variant="secondary" size="sm" loading={retryFailureMut.isPending} onClick={() => retryFailureMut.mutate(f.id)}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        ) : null,
    },
  ];

  if (!canView) {
    return <EmptyState title="Read permission required" description="You need accounting.reports.view to inspect journals and posting rules." />;
  }

  return (
    <div className="space-y-6">
      {/* Journals */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Journal Entries</CardTitle>
            <CardDescription>Double-entry manual and auto-posted general ledger journals.</CardDescription>
          </div>
          {canCreateJournal ? (
            <Button size="sm" onClick={() => { resetJournalForm(); setCreateOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New journal entry
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
            <Input
              className="w-56"
              placeholder="Search entry # or description..."
              value={jSearch}
              onChange={(e) => { setJSearch(e.target.value); setJQuery((q) => ({ ...q, page: 1 })); }}
              aria-label="Search journals"
            />
            <Select
              aria-label="Status filter"
              className="w-36"
              value={jStatus}
              onChange={(e) => { setJStatus(e.target.value); setJQuery((q) => ({ ...q, page: 1 })); }}
            >
              <option value="">All statuses</option>
              <option value="draft">Draft</option>
              <option value="posted">Posted</option>
              <option value="reversed">Reversed</option>
            </Select>
            <Input type="date" aria-label="From date" className="w-40" value={jFrom} onChange={(e) => { setJFrom(e.target.value); setJQuery((q) => ({ ...q, page: 1 })); }} />
            <Input type="date" aria-label="To date" className="w-40" value={jTo} onChange={(e) => { setJTo(e.target.value); setJQuery((q) => ({ ...q, page: 1 })); }} />
          </div>
          <DataTable
            columns={journalColumns}
            rows={journalsQ.data?.items}
            meta={journalsQ.data?.meta}
            query={jQuery}
            onQueryChange={(p) => setJQuery((prev) => ({ ...prev, ...p }))}
            loading={journalsQ.isPending}
            error={journalsQ.error}
            onRetry={() => void journalsQ.refetch()}
            rowKey={(j) => j.id}
            caption="Journal Entries"
            emptyTitle="No journal entries"
            emptyDescription="Create a balanced draft journal entry to post to the general ledger."
          />
        </CardContent>
      </Card>

      {/* Posting Rules */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Automated Posting Rules</CardTitle>
            <CardDescription>Versioned event-to-journal mapping rules for payroll, sales, POS, and procurement.</CardDescription>
          </div>
          {canManageConfig ? (
            <Button size="sm" variant="secondary" onClick={() => { setRuleError(null); setRuleOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New posting rule
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="p-0">
          <DataTable
            columns={ruleColumns}
            rows={rulesQ.data?.items}
            meta={rulesQ.data?.meta}
            query={rulesQuery}
            onQueryChange={(p) => setRulesQuery((prev) => ({ ...prev, ...p }))}
            loading={rulesQ.isPending}
            error={rulesQ.error}
            onRetry={() => void rulesQ.refetch()}
            rowKey={(r) => r.id}
            caption="Posting Rules"
            emptyTitle="No posting rules"
            emptyDescription="Configure event posting rules to automate subledger-to-GL journal entries."
          />
        </CardContent>
      </Card>

      {/* Posting Failures */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Posting Failures Queue</CardTitle>
            <CardDescription>Failed automated outbox posting attempts ready for inspection and retry.</CardDescription>
          </div>
          <Select aria-label="Failure status" className="w-36" value={failStatus} onChange={(e) => { setFailStatus(e.target.value); setFailQuery((q) => ({ ...q, page: 1 })); }}>
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
            <option value="">All</option>
          </Select>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable
            columns={failureColumns}
            rows={failuresQ.data?.items}
            meta={failuresQ.data?.meta}
            query={failQuery}
            onQueryChange={(p) => setFailQuery((prev) => ({ ...prev, ...p }))}
            loading={failuresQ.isPending}
            error={failuresQ.error}
            onRetry={() => void failuresQ.refetch()}
            rowKey={(f) => f.id}
            caption="Posting Failures"
            emptyTitle="No posting failures"
            emptyDescription="All automated accounting events posted cleanly."
          />
        </CardContent>
      </Card>

      {/* Create Journal Draft Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          className="max-w-3xl"
          title="Create journal draft"
          description="Enter at least two one-sided lines. Debits must equal credits before posting."
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setJError(null);
              createJournalMut.mutate();
            }}
          >
            <FormError message={jError} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Entry date" htmlFor="j-date" required>
                <Input id="j-date" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required />
              </Field>
              <Field label="Description" htmlFor="j-desc" required className="sm:col-span-2">
                <Input id="j-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Monthly office rent accrual" required />
              </Field>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Journal lines</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setLines((prev) => [...prev, { key: makeKey(), accountId: '', debit: '0', credit: '0', memo: '' }])}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add line
                </Button>
              </div>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full min-w-[34rem] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                      <th className="px-2 py-2">GL Account</th>
                      <th className="w-32 px-2 py-2 text-right">Debit</th>
                      <th className="w-32 px-2 py-2 text-right">Credit</th>
                      <th className="px-2 py-2">Memo</th>
                      <th className="w-10 px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, idx) => (
                      <tr key={line.key} className="border-b border-border last:border-0">
                        <td className="p-2">
                          <Select
                            aria-label={`Line ${idx + 1} account`}
                            value={line.accountId}
                            onChange={(e) =>
                              setLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, accountId: e.target.value } : l)))
                            }
                            required
                          >
                            <option value="">Select account...</option>
                            {(postableAccountsQ.data ?? []).map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} — {a.name}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="p-2">
                          <Input
                            aria-label={`Line ${idx + 1} debit`}
                            className="text-right tabular-nums"
                            inputMode="decimal"
                            value={line.debit}
                            onChange={(e) => {
                              const v = e.target.value;
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.key === line.key ? { ...l, debit: v, credit: v && v !== '0' && v !== '0.00' ? '0' : l.credit } : l,
                                ),
                              );
                            }}
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            aria-label={`Line ${idx + 1} credit`}
                            className="text-right tabular-nums"
                            inputMode="decimal"
                            value={line.credit}
                            onChange={(e) => {
                              const v = e.target.value;
                              setLines((prev) =>
                                prev.map((l) =>
                                  l.key === line.key ? { ...l, credit: v, debit: v && v !== '0' && v !== '0.00' ? '0' : l.debit } : l,
                                ),
                              );
                            }}
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            aria-label={`Line ${idx + 1} memo`}
                            value={line.memo}
                            placeholder="Optional"
                            onChange={(e) =>
                              setLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, memo: e.target.value } : l)))
                            }
                          />
                        </td>
                        <td className="p-2 text-center">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            disabled={lines.length <= 2}
                            aria-label="Remove line"
                            onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Live balance check bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-sm">
                <div className="flex items-center gap-4 tabular-nums">
                  <span>
                    Total Debits: <strong>{formatScaled4(balanceCheck.totalDr)}</strong>
                  </span>
                  <span>
                    Total Credits: <strong>{formatScaled4(balanceCheck.totalCr)}</strong>
                  </span>
                  <span>
                    Diff: <strong>{formatScaled4(balanceCheck.diff)}</strong>
                  </span>
                </div>
                {balanceCheck.isBalanced ? (
                  <Badge tone="success" className="gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Balanced
                  </Badge>
                ) : (
                  <Badge tone="warning" className="gap-1">
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    {balanceCheck.validLines ? 'Out of balance' : 'Each line needs positive debit OR credit'}
                  </Badge>
                )}
              </div>
            </div>

            <DialogFooter>
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createJournalMut.isPending}>Save draft</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View Journal Lines Dialog */}
      <Dialog open={!!viewingJournal} onOpenChange={(open) => { if (!open) setViewingJournal(null); }}>
        <DialogContent
          className="max-w-2xl"
          title={viewingJournal ? `Journal ${viewingJournal.entryNo ?? 'Draft'}` : 'Journal'}
          description={viewingJournal ? `${formatDate(viewingJournal.entryDate)} · ${viewingJournal.periodName} · ${viewingJournal.description}` : undefined}
        >
          {viewingJournal ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={viewingJournal.status} />
                {viewingJournal.sourceType ? <Badge tone="neutral">Source: {viewingJournal.sourceType}</Badge> : null}
                {viewingJournal.postedAt ? <span className="text-xs text-muted-foreground">Posted {formatDateTime(viewingJournal.postedAt)}</span> : null}
              </div>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Account</th>
                      <th className="px-3 py-2">Memo</th>
                      <th className="px-3 py-2 text-right">Debit</th>
                      <th className="px-3 py-2 text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {viewingJournal.lines.map((l) => (
                      <tr key={l.id} className="border-b border-border last:border-0">
                        <td className="px-3 py-2 text-muted-foreground">{l.lineNo}</td>
                        <td className="px-3 py-2">
                          <span className="font-mono text-xs">{l.accountCode}</span> {l.accountName}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{l.memo ?? '-'}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatMoney(l.debit)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatMoney(l.credit)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-border bg-muted/30 font-semibold">
                      <td colSpan={3} className="px-3 py-2">Totals</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatMoney(viewingJournal.totalDebit)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatMoney(viewingJournal.totalCredit)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <DialogFooter>
                <Button variant="secondary" onClick={() => setViewingJournal(null)}>Close</Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Post Journal Confirm */}
      <ConfirmDialog
        open={!!postTarget}
        onOpenChange={(open) => { if (!open) setPostTarget(null); }}
        title="Post journal entry?"
        description="Once posted, a journal entry becomes immutable and receives a sequence number. Errors can only be corrected by reversal."
        confirmLabel="Post to GL"
        loading={postJournalMut.isPending}
        onConfirm={() => { if (postTarget) postJournalMut.mutate(postTarget); }}
      />

      {/* Delete Draft Confirm */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title="Delete draft journal?"
        description="This permanently removes the unposted draft journal entry."
        confirmLabel="Delete draft"
        destructive
        loading={deleteJournalMut.isPending}
        onConfirm={() => { if (deleteTarget) deleteJournalMut.mutate(deleteTarget); }}
      />

      {/* Reverse Journal Dialog */}
      <Dialog open={!!reverseTarget} onOpenChange={(open) => { if (!open) setReverseTarget(null); }}>
        <DialogContent
          title={`Reverse ${reverseTarget?.entryNo ?? 'journal'}`}
          description="Creates and posts an equal-and-opposite journal entry."
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setRevError(null);
              reverseJournalMut.mutate();
            }}
          >
            <FormError message={revError} />
            <Field label="Reversal date" htmlFor="rev-date">
              <Input id="rev-date" type="date" value={revDate} onChange={(e) => setRevDate(e.target.value)} />
            </Field>
            <Field label="Description" htmlFor="rev-desc">
              <Input id="rev-desc" value={revDesc} onChange={(e) => setRevDesc(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setReverseTarget(null)}>Cancel</Button>
              <Button type="submit" variant="destructive" loading={reverseJournalMut.isPending}>Post reversal</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Posting Rule Dialog */}
      <Dialog open={ruleOpen} onOpenChange={setRuleOpen}>
        <DialogContent
          className="max-w-3xl"
          title="New posting rule version"
          description="Map an outbox domain event to balanced debit/credit GL lines."
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setRuleError(null);
              createRuleMut.mutate();
            }}
          >
            <FormError message={ruleError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Event type" htmlFor="pr-event" required>
                <Select id="pr-event" value={ruleEvent} onChange={(e) => setRuleEvent(e.target.value)}>
                  {FINANCE_EVENT_TYPES.map((ev) => (
                    <option key={ev} value={ev}>{ev}</option>
                  ))}
                </Select>
                {RULE_TEMPLATES[ruleEvent] ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="mt-1 px-0"
                    onClick={() => {
                      const tpl = RULE_TEMPLATES[ruleEvent]!;
                      setRuleName(tpl.name);
                      setRuleDescTpl(tpl.description);
                      setRuleLines(tpl.lines.map((l) => ({ ...l, key: makeKey(), accountCode: '' })));
                    }}
                  >
                    Use inter-branch template
                  </Button>
                ) : null}
              </Field>
              <Field label="Rule name" htmlFor="pr-name" required>
                <Input id="pr-name" value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="e.g. Standard Sales Posting" required />
              </Field>
            </div>
            <Field label="Journal description template" htmlFor="pr-desc" hint="Use {field} placeholders from the event payload.">
              <Input id="pr-desc" value={ruleDescTpl} onChange={(e) => setRuleDescTpl(e.target.value)} placeholder="e.g. Auto-post invoice {invoiceNo}" />
            </Field>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Mapping lines (min 2)</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setRuleLines((prev) => [...prev, { key: makeKey(), side: 'debit', accountCode: '', amountField: 'totalAmount', memo: '' }])}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add line
                </Button>
              </div>
              {ruleLines.map((rl, idx) => (
                <div key={rl.key} className="grid grid-cols-12 gap-2">
                  <Select
                    aria-label={`Rule line ${idx + 1} side`}
                    className="col-span-2"
                    value={rl.side}
                    onChange={(e) => setRuleLines((p) => p.map((x) => (x.key === rl.key ? { ...x, side: e.target.value as 'debit' | 'credit' } : x)))}
                  >
                    <option value="debit">Debit</option>
                    <option value="credit">Credit</option>
                  </Select>
                  <Select
                    aria-label={`Rule line ${idx + 1} account`}
                    className="col-span-3"
                    value={rl.accountCode}
                    onChange={(e) => setRuleLines((p) => p.map((x) => (x.key === rl.key ? { ...x, accountCode: e.target.value } : x)))}
                    required
                  >
                    <option value="">{rl.memo ? `${rl.memo} account...` : 'Account code...'}</option>
                    {(postableAccountsQ.data ?? []).map((a) => (
                      <option key={a.id} value={a.code}>{a.code} — {a.name}</option>
                    ))}
                  </Select>
                  <Input
                    aria-label={`Rule line ${idx + 1} amount field`}
                    className="col-span-3"
                    placeholder="amountField (e.g. totalAmount)"
                    value={rl.amountField}
                    onChange={(e) => setRuleLines((p) => p.map((x) => (x.key === rl.key ? { ...x, amountField: e.target.value } : x)))}
                    required
                  />
                  <Input
                    aria-label={`Rule line ${idx + 1} branch field`}
                    className="col-span-2"
                    placeholder="branchField"
                    title="Payload field with the branch id for this line (e.g. branchId, fromBranchId)"
                    value={rl.branchField ?? ''}
                    onChange={(e) => setRuleLines((p) => p.map((x) => (x.key === rl.key ? { ...x, branchField: e.target.value } : x)))}
                  />
                  <label className="col-span-1 flex items-center gap-1 text-xs" title="Skip this line when its amount is zero">
                    <Checkbox
                      aria-label={`Rule line ${idx + 1} optional`}
                      checked={!!rl.optional}
                      onChange={(e) => setRuleLines((p) => p.map((x) => (x.key === rl.key ? { ...x, optional: e.target.checked } : x)))}
                    />
                    Opt.
                  </label>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="col-span-1 h-9 w-9"
                    disabled={ruleLines.length <= 2}
                    onClick={() => setRuleLines((p) => p.filter((x) => x.key !== rl.key))}
                    aria-label="Remove mapping line"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={ruleActivate} onChange={(e) => setRuleActivate(e.target.checked)} />
              Activate immediately (deactivates previous version for this event)
            </label>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setRuleOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createRuleMut.isPending}>Create rule</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
