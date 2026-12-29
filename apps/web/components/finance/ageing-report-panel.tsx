'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, CreditCard, Download, RefreshCw } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import { PAYMENT_METHODS, type PaymentMethod, type SupplierPayment } from '@/components/purchasing/types';
import type { SalesPayment } from '@/components/sales-pos/types';
import {
  ChequeListEditor,
  emptyPaymentInstrument,
  makeChequeDraft,
  PaymentInstrumentFields,
  sumChequeDrafts,
  toChequesPayload,
  type ChequeDraft,
  type PaymentInstrumentValue,
} from './payment-instrument-fields';
import { formatMoney, type AgeingDocumentDetail, type AgeingResponse } from './types';

const BUCKET_PRESETS = [
  { label: '30 / 60 / 90 days', value: '30,60,90' },
  { label: '30 / 60 / 90 / 120 days', value: '30,60,90,120' },
  { label: '15 / 30 / 45 / 60 days', value: '15,30,45,60' },
  { label: '7 / 14 / 30 / 60 / 90 days', value: '7,14,30,60,90' },
] as const;

function csvEscape(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function sourceLabel(source: AgeingDocumentDetail['source']): string {
  if (source === 'procurement_invoice') return 'Procurement';
  if (source === 'sales_invoice') return 'Sales';
  return 'Subledger';
}

export interface AgeingReportPanelProps {
  defaultLedger?: 'ar' | 'ap';
  lockLedger?: boolean;
  asOf?: string;
  onAsOfChange?: (next: string) => void;
}

export function AgeingReportPanel({
  defaultLedger = 'ar',
  lockLedger = false,
  asOf: externalAsOf,
  onAsOfChange,
}: AgeingReportPanelProps) {
  const { can } = useSession();
  const canViewFinance = can('accounting.reports.view');
  const canPaySupplier = can('procurement.invoices.manage');
  const canReceiveSales = can('sales.invoices.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const [ledger, setLedger] = React.useState<'ar' | 'ap'>(defaultLedger);
  const [internalAsOf, setInternalAsOf] = React.useState(todayIso());
  const asOf = externalAsOf ?? internalAsOf;
  const setAsOf = onAsOfChange ?? setInternalAsOf;

  const [dateBasis, setDateBasis] = React.useState<'due_date' | 'invoice_date'>('due_date');
  const [buckets, setBuckets] = React.useState<string>('30,60,90');
  const [source, setSource] = React.useState<'all' | 'subledger' | 'operational'>('all');
  const [sortBy, setSortBy] = React.useState<'overdue' | 'total' | 'max_overdue_days' | 'party'>('overdue');
  const [expanded, setExpanded] = React.useState<Record<string, boolean>>({});

  // Quick-pay / receive modal state for Procurement AP and Sales AR invoices
  const [payDoc, setPayDoc] = React.useState<{ partyName: string; doc: AgeingDocumentDetail } | null>(null);
  const [payAmount, setPayAmount] = React.useState('');
  const [payDate, setPayDate] = React.useState(todayIso());
  const [payMethod, setPayMethod] = React.useState<PaymentMethod>('bank_transfer');
  const [payRef, setPayRef] = React.useState('');
  const [payInstrument, setPayInstrument] = React.useState<PaymentInstrumentValue>(() => emptyPaymentInstrument());
  const [payCheques, setPayCheques] = React.useState<ChequeDraft[]>(() => [makeChequeDraft()]);
  const [payNotes, setPayNotes] = React.useState('');
  const [payError, setPayError] = React.useState<string | null>(null);

  const activeLedger = lockLedger ? defaultLedger : ledger;

  const ageingQ = useQuery({
    queryKey: ['finance', 'stmt', 'ageing', activeLedger, asOf, dateBasis, buckets, source, sortBy],
    enabled: canViewFinance,
    queryFn: async () =>
      (
        await api.get<AgeingResponse>('/finance/reports/ageing', {
          ledger: activeLedger,
          asOf,
          dateBasis,
          buckets,
          source,
          sortBy,
        })
      ).data,
  });

  const recordPayment = useMutation({
    mutationFn: async (): Promise<{ paymentNo: string; count?: number }> => {
      if (!payDoc) throw new Error('No invoice selected');
      const common = {
        ...(payMethod === 'cheque'
          ? { cheques: toChequesPayload(payCheques) }
          : {
              amount: payAmount.trim(),
              bankAccountId: payInstrument.bankAccountId || undefined,
              bankName: payInstrument.bankName.trim() || undefined,
              bankBranch: payInstrument.bankBranch.trim() || undefined,
            }),
        paymentDate: payDate || undefined,
        method: payMethod,
        reference: payRef.trim() || undefined,
        notes: payNotes.trim() || undefined,
      };
      if (payDoc.doc.source === 'sales_invoice') {
        const res = await api.post<SalesPayment & { count?: number }>('/sales/payments', {
          salesInvoiceId: payDoc.doc.id,
          ...common,
        });
        return res.data;
      }
      const res = await api.post<SupplierPayment & { count?: number }>('/procurement/payments', {
        supplierInvoiceId: payDoc.doc.id,
        ...common,
      });
      return res.data;
    },
    onSuccess: (data) => {
      const count = data.count ?? 1;
      toast.success(count > 1 ? `${count} cheque payments recorded` : `${data.paymentNo} recorded`);
      setPayDoc(null);
      setPayError(null);
      setPayRef('');
      setPayInstrument(emptyPaymentInstrument());
      setPayCheques([makeChequeDraft()]);
      setPayNotes('');
      void qc.invalidateQueries({ queryKey: ['finance', 'stmt', 'ageing'] });
      void qc.invalidateQueries({ queryKey: ['procurement'] });
      void qc.invalidateQueries({ queryKey: ['sales'] });
    },
    onError: (err) => setPayError(errorMessage(err)),
  });

  const toggleParty = (partyId: string) =>
    setExpanded((cur) => ({ ...cur, [partyId]: !cur[partyId] }));

  const exportCsv = () => {
    const data = ageingQ.data;
    if (!data) return;
    const headers = [
      'Party',
      'Document #',
      'Reference',
      'Source',
      'Kind',
      'Invoice Date',
      'Due Date',
      'Overdue Days',
      'Bucket',
      'Currency',
      'Total Amount',
      'Paid As Of',
      'Open Amount',
      'Status',
    ];
    const lines = [headers.map(csvEscape).join(',')];
    for (const p of data.parties) {
      for (const d of p.documents) {
        lines.push(
          [
            p.partyName,
            d.docNo,
            d.reference ?? '',
            sourceLabel(d.source),
            d.kind,
            d.invoiceDate,
            d.dueDate,
            d.overdueDays,
            d.bucket,
            d.currency,
            d.amount,
            d.paidAmount,
            d.openAmount,
            d.status,
          ]
            .map(csvEscape)
            .join(','),
        );
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeLedger}-ageing-${data.asOf}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const data = ageingQ.data;
  const bucketDefs = data?.bucketDefs ?? [
    { key: 'current', label: 'Current', minDays: null, maxDays: 0 },
    { key: '1-30', label: '1–30 d', minDays: 1, maxDays: 30 },
    { key: '31-60', label: '31–60 d', minDays: 31, maxDays: 60 },
    { key: '61-90', label: '61–90 d', minDays: 61, maxDays: 90 },
    { key: '90+', label: '90+ d', minDays: 91, maxDays: null },
  ];

  return (
    <div className="space-y-4">
      {/* Controls */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-5">
          {!lockLedger ? (
            <div>
              <label htmlFor="age-ledger" className="mb-1 block text-xs text-muted-foreground">
                Ledger
              </label>
              <Select
                id="age-ledger"
                className="w-40"
                value={ledger}
                onChange={(e) => {
                  setLedger(e.target.value as 'ar' | 'ap');
                  setExpanded({});
                }}
              >
                <option value="ar">AR (Receivables)</option>
                <option value="ap">AP (Payables)</option>
              </Select>
            </div>
          ) : null}

          <div>
            <label htmlFor="age-asof" className="mb-1 block text-xs text-muted-foreground">
              As of date
            </label>
            <Input id="age-asof" type="date" className="w-40" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          </div>

          <div>
            <label htmlFor="age-basis" className="mb-1 block text-xs text-muted-foreground">
              Reference date
            </label>
            <Select
              id="age-basis"
              className="w-36"
              value={dateBasis}
              onChange={(e) => setDateBasis(e.target.value as 'due_date' | 'invoice_date')}
            >
              <option value="due_date">Due date</option>
              <option value="invoice_date">Invoice date</option>
            </Select>
          </div>

          <div>
            <label htmlFor="age-buckets" className="mb-1 block text-xs text-muted-foreground">
              Aging buckets
            </label>
            <Select id="age-buckets" className="w-48" value={buckets} onChange={(e) => setBuckets(e.target.value)}>
              {BUCKET_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="age-source" className="mb-1 block text-xs text-muted-foreground">
              Data source
            </label>
            <Select
              id="age-source"
              className="w-44"
              value={source}
              onChange={(e) => setSource(e.target.value as 'all' | 'subledger' | 'operational')}
            >
              <option value="all">All sources</option>
              <option value="operational">{activeLedger === 'ap' ? 'Procurement invoices' : 'Sales invoices'}</option>
              <option value="subledger">Finance subledger</option>
            </Select>
          </div>

          <div>
            <label htmlFor="age-sort" className="mb-1 block text-xs text-muted-foreground">
              Sort by
            </label>
            <Select
              id="age-sort"
              className="w-44"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'overdue' | 'total' | 'max_overdue_days' | 'party')}
            >
              <option value="overdue">Overdue (high → low)</option>
              <option value="total">Total (high → low)</option>
              <option value="max_overdue_days">Oldest overdue</option>
              <option value="party">Party (A → Z)</option>
            </Select>
          </div>

          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => void ageingQ.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
            </Button>
            <Button variant="secondary" size="sm" disabled={!data || data.parties.length === 0} onClick={exportCsv}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* KPI Strip */}
      {data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs text-muted-foreground">Total Open {activeLedger.toUpperCase()}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{formatMoney(data.summary.totalOpen)}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {data.summary.partyCount} {activeLedger === 'ap' ? 'suppliers' : 'customers'} · {data.summary.docCount} docs
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs text-muted-foreground">Current (Not Overdue)</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{formatMoney(data.summary.currentTotal)}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs text-muted-foreground">Total Overdue</div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-destructive">
                {formatMoney(data.summary.overdueTotal)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-xs text-muted-foreground">Overdue Ratio</div>
              <div className="mt-1 text-xl font-semibold tabular-nums">{data.summary.overduePercent}%</div>
              <div className="mt-0.5 text-xs text-muted-foreground">Basis: {humanize(data.dateBasis)}</div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Main Ageing Table with Drill-Down */}
      <Card>
        <CardHeader>
          <CardTitle>{activeLedger.toUpperCase()} Ageing Report</CardTitle>
          <CardDescription>
            Historical open {activeLedger === 'ar' ? 'receivables' : 'payables'} as of {formatDate(data?.asOf ?? asOf)} — click any row to drill down to individual invoices.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {ageingQ.isPending ? <TableSkeleton rows={5} cols={bucketDefs.length + 3} /> : null}
          {ageingQ.isError ? <ErrorState error={ageingQ.error} onRetry={() => void ageingQ.refetch()} /> : null}
          {data ? (
            data.parties.length === 0 ? (
              <EmptyState
                title="No open balances"
                description={`No open ${activeLedger.toUpperCase()} documents as of ${formatDate(asOf)}.`}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[48rem] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                      <th className="px-4 py-2">Party</th>
                      {bucketDefs.map((b) => (
                        <th key={b.key} className="px-3 py-2 text-right">
                          {b.label}
                        </th>
                      ))}
                      <th className="px-3 py-2 text-right">Overdue</th>
                      <th className="px-4 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.parties.map((p) => {
                      const isOpen = Boolean(expanded[p.partyId]);
                      const hasOverdue = Number(p.overdueTotal) > 0;
                      return (
                        <React.Fragment key={p.partyId}>
                          <tr
                            className="cursor-pointer border-b border-border hover:bg-muted/40"
                            onClick={() => toggleParty(p.partyId)}
                          >
                            <td className="px-4 py-2.5 font-medium">
                              <div className="flex items-center gap-2">
                                {isOpen ? (
                                  <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                )}
                                <span>{p.partyName}</span>
                                <span className="text-xs text-muted-foreground">({p.docCount})</span>
                                {p.maxOverdueDays > 0 ? (
                                  <Badge tone={p.maxOverdueDays > 60 ? 'danger' : 'warning'}>{p.maxOverdueDays}d</Badge>
                                ) : null}
                              </div>
                            </td>
                            {bucketDefs.map((b) => (
                              <td key={b.key} className="px-3 py-2.5 text-right tabular-nums">
                                {formatMoney(p.buckets[b.key] ?? '0.00')}
                              </td>
                            ))}
                            <td
                              className={`px-3 py-2.5 text-right font-medium tabular-nums ${hasOverdue ? 'text-destructive' : ''}`}
                            >
                              {formatMoney(p.overdueTotal)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatMoney(p.total)}</td>
                          </tr>
                          {isOpen ? (
                            <tr className="border-b border-border bg-muted/20">
                              <td colSpan={bucketDefs.length + 3} className="px-6 py-3">
                                <div className="overflow-x-auto rounded-md border border-border bg-background">
                                  <table className="w-full border-collapse text-xs">
                                    <thead>
                                      <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                                        <th className="px-3 py-1.5">Doc #</th>
                                        <th className="px-3 py-1.5">Ref</th>
                                        <th className="px-3 py-1.5">Source</th>
                                        <th className="px-3 py-1.5">Invoice Date</th>
                                        <th className="px-3 py-1.5">Due Date</th>
                                        <th className="px-3 py-1.5 text-right">Overdue</th>
                                        <th className="px-3 py-1.5 text-right">Total</th>
                                        <th className="px-3 py-1.5 text-right">Paid</th>
                                        <th className="px-3 py-1.5 text-right">Open</th>
                                        <th className="px-3 py-1.5">Status</th>
                                        {(activeLedger === 'ap' && canPaySupplier) || (activeLedger === 'ar' && canReceiveSales) ? (
                                          <th className="px-3 py-1.5 text-right">Action</th>
                                        ) : null}
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {p.documents.map((doc) => (
                                        <tr key={doc.id} className="border-b border-border last:border-0">
                                          <td className="px-3 py-1.5 font-mono">{doc.docNo}</td>
                                          <td className="px-3 py-1.5 font-mono text-muted-foreground">{doc.reference ?? '-'}</td>
                                          <td className="px-3 py-1.5">
                                            <Badge tone="neutral">{sourceLabel(doc.source)}</Badge>
                                          </td>
                                          <td className="px-3 py-1.5">{formatDate(doc.invoiceDate)}</td>
                                          <td className="px-3 py-1.5">{formatDate(doc.dueDate)}</td>
                                          <td className="px-3 py-1.5 text-right">
                                            {doc.overdueDays > 0 ? (
                                              <span className="font-medium text-destructive">{doc.overdueDays} d</span>
                                            ) : (
                                              <span className="text-muted-foreground">Current</span>
                                            )}
                                          </td>
                                          <td className="px-3 py-1.5 text-right font-mono">{formatMoney(doc.amount)}</td>
                                          <td className="px-3 py-1.5 text-right font-mono">{formatMoney(doc.paidAmount)}</td>
                                          <td className="px-3 py-1.5 text-right font-mono font-semibold">{formatMoney(doc.openAmount)}</td>
                                          <td className="px-3 py-1.5">
                                            <StatusBadge status={doc.status} />
                                          </td>
                                          {(activeLedger === 'ap' && canPaySupplier) || (activeLedger === 'ar' && canReceiveSales) ? (
                                            <td className="px-3 py-1.5 text-right">
                                              {((activeLedger === 'ap' && doc.source === 'procurement_invoice') ||
                                                (activeLedger === 'ar' && doc.source === 'sales_invoice')) &&
                                              Number(doc.openAmount) > 0 ? (
                                                <Button
                                                  variant="secondary"
                                                  size="sm"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    const today = todayIso();
                                                    setPayDoc({ partyName: p.partyName, doc });
                                                    setPayAmount(doc.openAmount);
                                                    setPayDate(today);
                                                    setPayMethod('bank_transfer');
                                                    setPayRef('');
                                                    setPayInstrument(emptyPaymentInstrument(today));
                                                    setPayCheques([makeChequeDraft({ amount: doc.openAmount, chequeDate: today })]);
                                                    setPayNotes('');
                                                    setPayError(null);
                                                  }}
                                                >
                                                  <CreditCard className="h-3 w-3" aria-hidden="true" />{' '}
                                                  {activeLedger === 'ar' ? 'Receive' : 'Pay'}
                                                </Button>
                                              ) : null}
                                            </td>
                                          ) : null}
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border bg-muted/30 font-semibold">
                      <td className="px-4 py-2.5">Total</td>
                      {bucketDefs.map((b) => (
                        <td key={b.key} className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(data.totals.buckets[b.key] ?? '0.00')}
                        </td>
                      ))}
                      <td className="px-3 py-2.5 text-right tabular-nums text-destructive">
                        {formatMoney(data.totals.overdueTotal)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(data.totals.total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )
          ) : null}
        </CardContent>
      </Card>

      {/* One-Click AP / AR Payment Modal */}
      <Dialog open={Boolean(payDoc)} onOpenChange={(o) => !o && setPayDoc(null)}>
        <DialogContent
          className="max-w-xl"
          title={
            payDoc
              ? `${payDoc.doc.source === 'sales_invoice' ? 'Receive Payment' : 'Record Payment'} — ${payDoc.doc.docNo}`
              : 'Record Payment'
          }
          description={
            payDoc
              ? `${payDoc.partyName} · Open balance: ${payDoc.doc.currency} ${formatMoney(payDoc.doc.openAmount)}`
              : undefined
          }
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              recordPayment.mutate();
            }}
          >
            <FormError message={payError} />
            <div className="grid gap-3 sm:grid-cols-2">
              {payMethod === 'cheque' ? (
                <Field label="Total cheque amount" htmlFor="age-pay-amount">
                  <Input id="age-pay-amount" readOnly className="bg-muted/40 font-mono" value={formatMoney(sumChequeDrafts(payCheques))} />
                </Field>
              ) : (
                <Field label="Amount" htmlFor="age-pay-amount" required>
                  <Input id="age-pay-amount" required placeholder="0.00" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                </Field>
              )}
              <Field label="Payment date" htmlFor="age-pay-date" required>
                <Input id="age-pay-date" type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              </Field>
              <Field label="Method" htmlFor="age-pay-method" required>
                <Select
                  id="age-pay-method"
                  required
                  value={payMethod}
                  onChange={(e) => {
                    const next = e.target.value as PaymentMethod;
                    setPayMethod(next);
                    if (next === 'cheque' && payCheques.length === 1 && !payCheques[0]!.amount) {
                      setPayCheques([makeChequeDraft({ amount: payAmount || payDoc?.doc.openAmount || '', chequeDate: payDate })]);
                    }
                  }}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {humanize(m)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reference" htmlFor="age-pay-ref">
                <Input id="age-pay-ref" placeholder="Voucher / transfer ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} />
              </Field>
            </div>
            {payMethod === 'cheque' ? (
              <ChequeListEditor
                idPrefix="age-pay"
                cheques={payCheques}
                onChange={setPayCheques}
                direction={payDoc?.doc.source === 'sales_invoice' ? 'receivable' : 'payable'}
                currency={payDoc?.doc.currency}
                maxBalance={payDoc ? Number(payDoc.doc.openAmount) : null}
                defaultDate={payDate}
              />
            ) : (
              <PaymentInstrumentFields
                idPrefix="age-pay"
                method={payMethod}
                value={payInstrument}
                onChange={setPayInstrument}
                direction={payDoc?.doc.source === 'sales_invoice' ? 'receivable' : 'payable'}
              />
            )}
            <Field label="Notes" htmlFor="age-pay-notes">
              <Textarea id="age-pay-notes" rows={2} placeholder="Optional payment notes" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setPayDoc(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={recordPayment.isPending}>
                <CreditCard className="h-4 w-4" aria-hidden="true" />{' '}
                {payDoc?.doc.source === 'sales_invoice' ? 'Record receipt' : 'Record payment'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
