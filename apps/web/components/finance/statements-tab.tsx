'use client';

import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import {
  firstOfYearIso,
  formatMoney,
  type AgeingResponse,
  type BalanceSheetResponse,
  type CashFlowResponse,
  type GeneralLedgerResponse,
  type GlAccount,
  type ProfitAndLossResponse,
  type TrialBalanceResponse,
} from './types';

type StatementKind = 'trial-balance' | 'general-ledger' | 'profit-and-loss' | 'balance-sheet' | 'cash-flow' | 'ageing';

const STATEMENTS: { id: StatementKind; label: string }[] = [
  { id: 'trial-balance', label: 'Trial Balance' },
  { id: 'general-ledger', label: 'General Ledger' },
  { id: 'profit-and-loss', label: 'Profit & Loss' },
  { id: 'balance-sheet', label: 'Balance Sheet' },
  { id: 'cash-flow', label: 'Cash Flow' },
  { id: 'ageing', label: 'AR / AP Ageing' },
];

export function StatementsTab() {
  const { can } = useSession();
  const canView = can('accounting.reports.view');

  const [kind, setKind] = React.useState<StatementKind>('trial-balance');
  const [from, setFrom] = React.useState(firstOfYearIso());
  const [to, setTo] = React.useState(todayIso());
  const [asOf, setAsOf] = React.useState(todayIso());
  const [includeZero, setIncludeZero] = React.useState(false);
  const [accountId, setAccountId] = React.useState('');
  const [ageingLedger, setAgeingLedger] = React.useState<'ar' | 'ap'>('ar');

  const accountsQ = useQuery({
    queryKey: ['finance', 'accounts', 'all-for-gl'],
    enabled: canView,
    queryFn: async () => (await listOf<GlAccount>('/finance/accounts', { pageSize: 100, sort: 'code' })).items,
  });

  const effectiveAccountId = accountId || accountsQ.data?.[0]?.id || '';

  const tbQ = useQuery({
    queryKey: ['finance', 'stmt', 'tb', asOf, includeZero],
    enabled: canView && kind === 'trial-balance',
    queryFn: async () =>
      (await api.get<TrialBalanceResponse>('/finance/reports/trial-balance', { asOf, includeZero: includeZero ? 'true' : undefined })).data,
  });

  const glQ = useQuery({
    queryKey: ['finance', 'stmt', 'gl', effectiveAccountId, from, to],
    enabled: canView && kind === 'general-ledger' && !!effectiveAccountId && !!from && !!to,
    queryFn: async () => (await api.get<GeneralLedgerResponse>('/finance/reports/general-ledger', { accountId: effectiveAccountId, from, to })).data,
  });

  const pnlQ = useQuery({
    queryKey: ['finance', 'stmt', 'pnl', from, to],
    enabled: canView && kind === 'profit-and-loss' && !!from && !!to,
    queryFn: async () => (await api.get<ProfitAndLossResponse>('/finance/reports/profit-and-loss', { from, to })).data,
  });

  const bsQ = useQuery({
    queryKey: ['finance', 'stmt', 'bs', asOf],
    enabled: canView && kind === 'balance-sheet',
    queryFn: async () => (await api.get<BalanceSheetResponse>('/finance/reports/balance-sheet', { asOf })).data,
  });

  const cfQ = useQuery({
    queryKey: ['finance', 'stmt', 'cf', from, to],
    enabled: canView && kind === 'cash-flow' && !!from && !!to,
    queryFn: async () => (await api.get<CashFlowResponse>('/finance/reports/cash-flow', { from, to })).data,
  });

  const ageingQ = useQuery({
    queryKey: ['finance', 'stmt', 'ageing', ageingLedger, asOf],
    enabled: canView && kind === 'ageing',
    queryFn: async () => (await api.get<AgeingResponse>('/finance/reports/ageing', { ledger: ageingLedger, asOf })).data,
  });

  const refetchActive = () => {
    if (kind === 'trial-balance') void tbQ.refetch();
    else if (kind === 'general-ledger') void glQ.refetch();
    else if (kind === 'profit-and-loss') void pnlQ.refetch();
    else if (kind === 'balance-sheet') void bsQ.refetch();
    else if (kind === 'cash-flow') void cfQ.refetch();
    else void ageingQ.refetch();
  };

  if (!canView) {
    return <EmptyState title="Read permission required" description="You need accounting.reports.view to view financial statements." />;
  }

  return (
    <div className="space-y-4">
      {/* Statement switcher & filters */}
      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {STATEMENTS.map((s) => (
              <Button
                key={s.id}
                size="sm"
                variant={kind === s.id ? 'default' : 'secondary'}
                onClick={() => setKind(s.id)}
              >
                {s.label}
              </Button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-3 border-t border-border pt-3">
            {kind === 'general-ledger' ? (
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                GL Account
                <Select className="w-64" value={effectiveAccountId} onChange={(e) => setAccountId(e.target.value)}>
                  {(accountsQ.data ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </Select>
              </label>
            ) : null}

            {kind === 'ageing' ? (
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                Ledger
                <Select className="w-36" value={ageingLedger} onChange={(e) => setAgeingLedger(e.target.value as 'ar' | 'ap')}>
                  <option value="ar">AR (Receivables)</option>
                  <option value="ap">AP (Payables)</option>
                </Select>
              </label>
            ) : null}

            {kind === 'trial-balance' || kind === 'balance-sheet' || kind === 'ageing' ? (
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                As of date
                <Input type="date" className="w-40" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
              </label>
            ) : null}

            {kind === 'general-ledger' || kind === 'profit-and-loss' || kind === 'cash-flow' ? (
              <>
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  From
                  <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  To
                  <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
                </label>
              </>
            ) : null}

            {kind === 'trial-balance' ? (
              <label className="flex h-9 items-center gap-2 text-sm text-muted-foreground">
                <Checkbox checked={includeZero} onChange={(e) => setIncludeZero(e.target.checked)} />
                Include zero balances
              </label>
            ) : null}

            <Button size="sm" variant="secondary" onClick={refetchActive}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 1. Trial Balance */}
      {kind === 'trial-balance' ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Trial Balance</CardTitle>
              <CardDescription>As of {formatDate(tbQ.data?.asOf ?? asOf)}</CardDescription>
            </div>
            {tbQ.data ? (
              <Badge tone={tbQ.data.isBalanced ? 'success' : 'danger'} className="gap-1">
                {tbQ.data.isBalanced ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
                {tbQ.data.isBalanced ? 'Balanced' : 'Unbalanced'}
              </Badge>
            ) : null}
          </CardHeader>
          <CardContent className="p-0">
            {tbQ.isPending ? <TableSkeleton rows={6} cols={6} /> : null}
            {tbQ.isError ? <ErrorState error={tbQ.error} onRetry={() => void tbQ.refetch()} /> : null}
            {tbQ.data ? (
              tbQ.data.rows.length === 0 ? (
                <EmptyState title="No posted balances" description="Post journal entries to see accounts in the trial balance." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[40rem] border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                        <th className="px-4 py-2">Code</th>
                        <th className="px-4 py-2">Account</th>
                        <th className="px-4 py-2">Type</th>
                        <th className="px-4 py-2 text-right">Total Debit</th>
                        <th className="px-4 py-2 text-right">Total Credit</th>
                        <th className="px-4 py-2 text-right">Debit Bal</th>
                        <th className="px-4 py-2 text-right">Credit Bal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tbQ.data.rows.map((r) => (
                        <tr key={r.accountId} className="border-b border-border last:border-0 hover:bg-muted/40">
                          <td className="px-4 py-2 font-mono">{r.code}</td>
                          <td className="px-4 py-2 font-medium">{r.name}</td>
                          <td className="px-4 py-2 capitalize text-muted-foreground">{r.type}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(r.debitTotal)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(r.creditTotal)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(r.debitBalance)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(r.creditBalance)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                        <td colSpan={3} className="px-4 py-2.5">Totals</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(tbQ.data.totalDebit)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(tbQ.data.totalCredit)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(tbQ.data.totalDebitBalance)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(tbQ.data.totalCreditBalance)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* 2. General Ledger */}
      {kind === 'general-ledger' ? (
        <Card>
          <CardHeader>
            <CardTitle>
              General Ledger {glQ.data ? `— ${glQ.data.account.code} ${glQ.data.account.name}` : ''}
            </CardTitle>
            <CardDescription>
              {formatDate(from)} to {formatDate(to)}
              {glQ.data ? ` · Normal balance: ${humanize(glQ.data.account.normalBalance)}` : ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {glQ.isPending ? <TableSkeleton rows={6} cols={6} /> : null}
            {glQ.isError ? <ErrorState error={glQ.error} onRetry={() => void glQ.refetch()} /> : null}
            {glQ.data ? (
              <>
                <div className="grid grid-cols-2 gap-3 border-b border-border bg-muted/20 p-4 sm:grid-cols-4">
                  <div>
                    <p className="text-xs text-muted-foreground">Opening Balance</p>
                    <p className="text-lg font-semibold tabular-nums">{formatMoney(glQ.data.openingBalance)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Period Debits</p>
                    <p className="text-lg font-semibold tabular-nums">{formatMoney(glQ.data.periodDebit)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Period Credits</p>
                    <p className="text-lg font-semibold tabular-nums">{formatMoney(glQ.data.periodCredit)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Closing Balance</p>
                    <p className="text-lg font-semibold tabular-nums">{formatMoney(glQ.data.closingBalance)}</p>
                  </div>
                </div>
                {glQ.data.lines.length === 0 ? (
                  <EmptyState title="No ledger activity" description="No posted lines exist for this account in the selected date range." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[40rem] border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                          <th className="px-4 py-2">Date</th>
                          <th className="px-4 py-2">Entry #</th>
                          <th className="px-4 py-2">Description / Memo</th>
                          <th className="px-4 py-2 text-right">Debit</th>
                          <th className="px-4 py-2 text-right">Credit</th>
                          <th className="px-4 py-2 text-right">Running Bal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {glQ.data.lines.map((l) => (
                          <tr key={`${l.journalEntryId}-${l.lineNo}`} className="border-b border-border last:border-0 hover:bg-muted/40">
                            <td className="px-4 py-2 tabular-nums">{formatDate(l.entryDate)}</td>
                            <td className="px-4 py-2 font-mono text-xs">{l.entryNo ?? '-'}</td>
                            <td className="px-4 py-2">
                              <p>{l.description}</p>
                              {l.memo ? <p className="text-xs text-muted-foreground">{l.memo}</p> : null}
                            </td>
                            <td className="px-4 py-2 text-right tabular-nums">{formatMoney(l.debit)}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{formatMoney(l.credit)}</td>
                            <td className="px-4 py-2 text-right font-medium tabular-nums">{formatMoney(l.runningBalance)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* 3. Profit & Loss */}
      {kind === 'profit-and-loss' ? (
        <Card>
          <CardHeader>
            <CardTitle>Profit &amp; Loss Statement</CardTitle>
            <CardDescription>{formatDate(from)} to {formatDate(to)}</CardDescription>
          </CardHeader>
          <CardContent>
            {pnlQ.isPending ? <TableSkeleton rows={6} cols={3} /> : null}
            {pnlQ.isError ? <ErrorState error={pnlQ.error} onRetry={() => void pnlQ.refetch()} /> : null}
            {pnlQ.data ? (
              <div className="space-y-6">
                <div>
                  <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Revenue</h3>
                  <table className="w-full border-collapse text-sm">
                    <tbody>
                      {pnlQ.data.revenue.length === 0 ? (
                        <tr><td className="py-2 text-muted-foreground">No revenue recorded</td></tr>
                      ) : (
                        pnlQ.data.revenue.map((r) => (
                          <tr key={r.accountId} className="border-b border-border/60">
                            <td className="py-2 font-mono text-xs text-muted-foreground w-28">{r.code}</td>
                            <td className="py-2">{r.name}</td>
                            <td className="py-2 text-right tabular-nums">{formatMoney(r.amount)}</td>
                          </tr>
                        ))
                      )}
                      <tr className="border-t border-border font-semibold">
                        <td colSpan={2} className="py-2">Total Revenue</td>
                        <td className="py-2 text-right tabular-nums">{formatMoney(pnlQ.data.totalRevenue)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Expenses</h3>
                  <table className="w-full border-collapse text-sm">
                    <tbody>
                      {pnlQ.data.expenses.length === 0 ? (
                        <tr><td className="py-2 text-muted-foreground">No expenses recorded</td></tr>
                      ) : (
                        pnlQ.data.expenses.map((r) => (
                          <tr key={r.accountId} className="border-b border-border/60">
                            <td className="py-2 font-mono text-xs text-muted-foreground w-28">{r.code}</td>
                            <td className="py-2">{r.name}</td>
                            <td className="py-2 text-right tabular-nums">{formatMoney(r.amount)}</td>
                          </tr>
                        ))
                      )}
                      <tr className="border-t border-border font-semibold">
                        <td colSpan={2} className="py-2">Total Expenses</td>
                        <td className="py-2 text-right tabular-nums">{formatMoney(pnlQ.data.totalExpenses)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between rounded-md border border-border bg-muted/30 px-4 py-3 text-base font-semibold">
                  <span>Net Income</span>
                  <span className="tabular-nums">{formatMoney(pnlQ.data.netIncome)}</span>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* 4. Balance Sheet */}
      {kind === 'balance-sheet' ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Balance Sheet</CardTitle>
              <CardDescription>As of {formatDate(bsQ.data?.asOf ?? asOf)}</CardDescription>
            </div>
            {bsQ.data ? (
              <Badge tone={bsQ.data.isBalanced ? 'success' : 'danger'} className="gap-1">
                {bsQ.data.isBalanced ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
                {bsQ.data.isBalanced ? 'Assets = L + E' : 'Out of balance'}
              </Badge>
            ) : null}
          </CardHeader>
          <CardContent>
            {bsQ.isPending ? <TableSkeleton rows={6} cols={3} /> : null}
            {bsQ.isError ? <ErrorState error={bsQ.error} onRetry={() => void bsQ.refetch()} /> : null}
            {bsQ.data ? (
              <div className="grid gap-6 lg:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Assets</h3>
                  <table className="w-full border-collapse text-sm">
                    <tbody>
                      {bsQ.data.assets.length === 0 ? (
                        <tr><td className="py-2 text-muted-foreground">No asset balances</td></tr>
                      ) : (
                        bsQ.data.assets.map((a) => (
                          <tr key={a.accountId} className="border-b border-border/60">
                            <td className="py-2 font-mono text-xs text-muted-foreground w-24">{a.code}</td>
                            <td className="py-2">{a.name}</td>
                            <td className="py-2 text-right tabular-nums">{formatMoney(a.amount)}</td>
                          </tr>
                        ))
                      )}
                      <tr className="border-t-2 border-border font-semibold">
                        <td colSpan={2} className="py-2.5">Total Assets</td>
                        <td className="py-2.5 text-right tabular-nums">{formatMoney(bsQ.data.totalAssets)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="space-y-5">
                  <div>
                    <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Liabilities</h3>
                    <table className="w-full border-collapse text-sm">
                      <tbody>
                        {bsQ.data.liabilities.length === 0 ? (
                          <tr><td className="py-2 text-muted-foreground">No liability balances</td></tr>
                        ) : (
                          bsQ.data.liabilities.map((l) => (
                            <tr key={l.accountId} className="border-b border-border/60">
                              <td className="py-2 font-mono text-xs text-muted-foreground w-24">{l.code}</td>
                              <td className="py-2">{l.name}</td>
                              <td className="py-2 text-right tabular-nums">{formatMoney(l.amount)}</td>
                            </tr>
                          ))
                        )}
                        <tr className="border-t border-border font-semibold">
                          <td colSpan={2} className="py-2">Total Liabilities</td>
                          <td className="py-2 text-right tabular-nums">{formatMoney(bsQ.data.totalLiabilities)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Equity</h3>
                    <table className="w-full border-collapse text-sm">
                      <tbody>
                        {bsQ.data.equity.map((eq) => (
                          <tr key={eq.accountId} className="border-b border-border/60">
                            <td className="py-2 font-mono text-xs text-muted-foreground w-24">{eq.code}</td>
                            <td className="py-2">{eq.name}</td>
                            <td className="py-2 text-right tabular-nums">{formatMoney(eq.amount)}</td>
                          </tr>
                        ))}
                        <tr className="border-b border-border/60">
                          <td className="py-2 font-mono text-xs text-muted-foreground">—</td>
                          <td className="py-2 italic">Current Period Earnings</td>
                          <td className="py-2 text-right tabular-nums">{formatMoney(bsQ.data.currentEarnings)}</td>
                        </tr>
                        <tr className="border-t-2 border-border font-semibold">
                          <td colSpan={2} className="py-2.5">Total Liabilities &amp; Equity</td>
                          <td className="py-2.5 text-right tabular-nums">{formatMoney(bsQ.data.totalLiabilitiesAndEquity)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* 5. Cash Flow */}
      {kind === 'cash-flow' ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Statement of Cash Flows</CardTitle>
              <CardDescription>{formatDate(from)} to {formatDate(to)} (Direct method)</CardDescription>
            </div>
            {cfQ.data ? (
              <Badge tone={cfQ.data.isReconciled ? 'success' : 'warning'}>
                {cfQ.data.isReconciled ? 'Reconciled' : 'Unreconciled'}
              </Badge>
            ) : null}
          </CardHeader>
          <CardContent>
            {cfQ.isPending ? <TableSkeleton rows={5} cols={2} /> : null}
            {cfQ.isError ? <ErrorState error={cfQ.error} onRetry={() => void cfQ.refetch()} /> : null}
            {cfQ.data ? (
              <dl className="divide-y divide-border text-sm">
                <div className="flex justify-between py-2.5">
                  <dt className="text-muted-foreground">Opening Cash &amp; Cash Equivalents</dt>
                  <dd className="font-medium tabular-nums">{formatMoney(cfQ.data.openingCash)}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt>Cash Flows from Operating Activities</dt>
                  <dd className="font-medium tabular-nums">{formatMoney(cfQ.data.operating)}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt>Cash Flows from Investing Activities</dt>
                  <dd className="font-medium tabular-nums">{formatMoney(cfQ.data.investing)}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt>Cash Flows from Financing Activities</dt>
                  <dd className="font-medium tabular-nums">{formatMoney(cfQ.data.financing)}</dd>
                </div>
                <div className="flex justify-between py-2.5 font-medium">
                  <dt>Net Change in Cash</dt>
                  <dd className="tabular-nums">{formatMoney(cfQ.data.netCashChange)}</dd>
                </div>
                <div className="flex justify-between bg-muted/30 px-2 py-3 text-base font-semibold">
                  <dt>Closing Cash &amp; Cash Equivalents</dt>
                  <dd className="tabular-nums">{formatMoney(cfQ.data.closingCash)}</dd>
                </div>
              </dl>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* 6. AR / AP Ageing */}
      {kind === 'ageing' ? (
        <Card>
          <CardHeader>
            <CardTitle>{ageingLedger.toUpperCase()} Ageing Report</CardTitle>
            <CardDescription>Open {ageingLedger === 'ar' ? 'receivables' : 'payables'} as of {formatDate(ageingQ.data?.asOf ?? asOf)}</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {ageingQ.isPending ? <TableSkeleton rows={5} cols={7} /> : null}
            {ageingQ.isError ? <ErrorState error={ageingQ.error} onRetry={() => void ageingQ.refetch()} /> : null}
            {ageingQ.data ? (
              ageingQ.data.parties.length === 0 ? (
                <EmptyState title="No open balances" description={`No open ${ageingLedger.toUpperCase()} documents as of ${formatDate(asOf)}.`} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[40rem] border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                        <th className="px-4 py-2">Party</th>
                        <th className="px-4 py-2 text-right">Current</th>
                        <th className="px-4 py-2 text-right">1–30 d</th>
                        <th className="px-4 py-2 text-right">31–60 d</th>
                        <th className="px-4 py-2 text-right">61–90 d</th>
                        <th className="px-4 py-2 text-right">90+ d</th>
                        <th className="px-4 py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ageingQ.data.parties.map((p) => (
                        <tr key={p.partyId} className="border-b border-border last:border-0 hover:bg-muted/40">
                          <td className="px-4 py-2 font-medium">{p.partyName}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(p.current)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(p['1-30'])}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(p['31-60'])}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(p['61-90'])}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{formatMoney(p['90+'])}</td>
                          <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatMoney(p.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                        <td className="px-4 py-2.5">Total</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(ageingQ.data.totals.current)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(ageingQ.data.totals['1-30'])}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(ageingQ.data.totals['31-60'])}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(ageingQ.data.totals['61-90'])}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(ageingQ.data.totals['90+'])}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(ageingQ.data.totals.total)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
