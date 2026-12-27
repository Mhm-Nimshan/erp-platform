'use client';

import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api, errorMessage } from '@/lib/api';
import { formatDate, formatMoney, humanize, todayIso } from '@/lib/utils';
import type { CustomerStatement } from './types';

function formatQtyDisplay(qty: string | null): string {
  if (qty === null || qty === undefined || qty === '') return '';
  const n = Number(qty);
  if (!Number.isFinite(n)) return qty;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  }).format(n);
}

function escapeHtml(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function buildStatementHtml(statement: CustomerStatement): string {
  const cur = statement.customer.currency;
  const periodText =
    statement.period.from && statement.period.to
      ? `As at ${statement.period.from} To ${statement.period.to}`
      : statement.period.from
        ? `From ${statement.period.from}`
        : statement.period.to
          ? `Up to ${statement.period.to}`
          : `All Transactions (As at ${todayIso()})`;

  const ledgerRows = statement.entries
    .map(
      (e) => `
      <tr>
        <td>${escapeHtml(e.date)}</td>
        <td>${escapeHtml(e.particulars)}</td>
        <td>${escapeHtml(e.note)}</td>
        <td class="num">${escapeHtml(formatQtyDisplay(e.qty))}</td>
        <td>${escapeHtml(e.rcptNo)}</td>
        <td class="num">${Number(e.debit) !== 0 ? escapeHtml(formatMoney(e.debit)) : ''}</td>
        <td class="num">${Number(e.credit) !== 0 ? escapeHtml(formatMoney(e.credit)) : ''}</td>
        <td class="num">${escapeHtml(formatMoney(e.balance))}</td>
      </tr>`,
    )
    .join('');

  const orderRows = statement.orders
    .map(
      (o) => `
      <tr>
        <td>${escapeHtml(o.date)}</td>
        <td>${escapeHtml(o.orderNo ? `${o.orderNo} / ${o.invoiceNo}` : o.invoiceNo)}</td>
        <td>${escapeHtml(o.salesRepName ?? '-')}</td>
        <td class="num">${escapeHtml(formatMoney(o.total))}</td>
        <td class="num">${escapeHtml(formatMoney(o.creditNotes))}</td>
        <td class="num">${escapeHtml(formatMoney(o.paid))}</td>
        <td class="num">${escapeHtml(formatMoney(o.balance))}</td>
      </tr>`,
    )
    .join('');

  const chequeRows = statement.cheques
    .map(
      (c) => `
      <tr>
        <td>${escapeHtml(c.date)}</td>
        <td>${escapeHtml(c.chequeNo ?? '-')}</td>
        <td>${escapeHtml(c.bankName ?? '-')}</td>
        <td>${escapeHtml(c.bankBranch ?? '-')}</td>
        <td>${escapeHtml(c.chequeDate ?? '-')}</td>
        <td class="num">${escapeHtml(formatMoney(c.amount))}</td>
        <td>${escapeHtml(humanize(c.status))}</td>
      </tr>`,
    )
    .join('');

  const returnChequeRows = statement.returnedCheques
    .map(
      (r) => `
      <tr>
        <td>${escapeHtml(r.date)}</td>
        <td>${escapeHtml(r.refNo)}</td>
        <td>${escapeHtml(r.customerName)}</td>
        <td>${escapeHtml(r.chequeNo ?? '-')}</td>
        <td class="num">${escapeHtml(formatMoney(r.amount))}</td>
        <td>${escapeHtml([r.bankName, r.bankBranch].filter(Boolean).join(' / ') || '-')}</td>
        <td>${escapeHtml(humanize(r.status))}</td>
      </tr>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Customer Statement - ${escapeHtml(statement.customer.customerCode)} ${escapeHtml(statement.customer.name)}</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #111827; margin: 20px; }
    h1 { font-size: 18px; margin: 0 0 4px 0; text-align: center; }
    h2 { font-size: 13px; margin: 18px 0 6px 0; text-transform: uppercase; letter-spacing: 0.04em; color: #374151; }
    .subtitle { text-align: center; color: #4b5563; margin-bottom: 4px; }
    .customer { text-align: center; font-weight: 700; font-size: 14px; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td { border: 1px solid #d1d5db; padding: 5px 8px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; font-weight: 700; font-size: 11px; text-transform: uppercase; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bf-row td, .total-row td { background: #f9fafb; font-weight: 700; }
    @media print { body { margin: 8px; } }
  </style>
</head>
<body>
  <h1>Customer Statement</h1>
  <div class="subtitle">${escapeHtml(periodText)} · Currency: ${escapeHtml(cur)}</div>
  <div class="customer">${escapeHtml(statement.customer.customerCode)} - ${escapeHtml(statement.customer.name)}</div>

  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Particulars</th>
        <th>Note</th>
        <th class="num">Qty</th>
        <th>Rcpt No</th>
        <th class="num">Debit</th>
        <th class="num">Credit</th>
        <th class="num">Balance</th>
      </tr>
    </thead>
    <tbody>
      <tr class="bf-row">
        <td></td>
        <td>B/F</td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td class="num">${escapeHtml(formatMoney(statement.openingBalance))}</td>
      </tr>
      ${ledgerRows}
      <tr class="total-row">
        <td colspan="5">Total</td>
        <td class="num">${escapeHtml(formatMoney(statement.totalDebit))}</td>
        <td class="num">${escapeHtml(formatMoney(statement.totalCredit))}</td>
        <td class="num"></td>
      </tr>
      <tr class="total-row">
        <td colspan="7">C/F (Closing Balance)</td>
        <td class="num">${escapeHtml(formatMoney(statement.closingBalance, cur))}</td>
      </tr>
    </tbody>
  </table>

  <h2>Order Details</h2>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Order / Invoice ID</th>
        <th>Sales Rep</th>
        <th class="num">Total</th>
        <th class="num">Returns</th>
        <th class="num">Paid</th>
        <th class="num">Balance</th>
      </tr>
    </thead>
    <tbody>
      ${orderRows || '<tr><td colspan="7">No invoices in this period.</td></tr>'}
      <tr class="total-row">
        <td colspan="6">Total Balance</td>
        <td class="num">${escapeHtml(formatMoney(statement.ordersTotalBalance, cur))}</td>
      </tr>
    </tbody>
  </table>

  <h2>Cheque Details</h2>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Chq No</th>
        <th>Bank</th>
        <th>Branch</th>
        <th>Chq Date</th>
        <th class="num">Amount</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${chequeRows || '<tr><td colspan="7">No cheques in this period.</td></tr>'}
      <tr class="total-row">
        <td colspan="5">Total Cheques</td>
        <td class="num">${escapeHtml(formatMoney(statement.chequesTotalAmount, cur))}</td>
        <td></td>
      </tr>
    </tbody>
  </table>

  <h2>Return Cheque Details</h2>
  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Ref No</th>
        <th>Customer</th>
        <th>Chq No</th>
        <th class="num">Amount</th>
        <th>Bank / Branch</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${returnChequeRows || '<tr><td colspan="7">No returned cheques in this period.</td></tr>'}
      <tr class="total-row">
        <td colspan="4">Total Returned Cheques</td>
        <td class="num">${escapeHtml(formatMoney(statement.returnedChequesTotalAmount, cur))}</td>
        <td colspan="2"></td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;
}

export interface CustomerStatementDialogProps {
  customerId: string | null;
  customerLabel?: string;
  onClose: () => void;
}

export function CustomerStatementDialog({ customerId, customerLabel, onClose }: CustomerStatementDialogProps) {
  const [fromDate, setFromDate] = React.useState('');
  const [toDate, setToDate] = React.useState('');

  React.useEffect(() => {
    if (customerId) {
      setFromDate('');
      setToDate('');
    }
  }, [customerId]);

  const dateInvalid = Boolean(fromDate && toDate && fromDate > toDate);

  const statementQuery = useQuery({
    queryKey: ['sales', 'customer-statement', customerId, fromDate, toDate],
    enabled: Boolean(customerId) && !dateInvalid,
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await api.get<CustomerStatement>(`/sales/customers/${customerId}/statement${suffix}`);
      return res.data;
    },
  });

  const statement = statementQuery.data;
  const currency = statement?.customer.currency ?? 'LKR';

  const setPresetThisMonth = () => {
    const today = todayIso();
    setFromDate(`${today.slice(0, 7)}-01`);
    setToDate(today);
  };

  const setPresetThisYear = () => {
    const today = todayIso();
    setFromDate(`${today.slice(0, 4)}-01-01`);
    setToDate(today);
  };

  const setPresetAllTime = () => {
    setFromDate('');
    setToDate('');
  };

  const handlePrint = () => {
    if (!statement) return;
    const html = buildStatementHtml(statement);
    const popup = window.open('', '_blank', 'width=1024,height=768');
    if (!popup) return;
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.focus();
    popup.print();
  };

  const handleExportExcel = () => {
    if (!statement) return;
    const html = buildStatementHtml(statement);
    const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeCode = statement.customer.customerCode.replace(/[^a-zA-Z0-9_-]/g, '_');
    a.href = url;
    a.download = `Statement_${safeCode}_${todayIso()}.xls`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open={Boolean(customerId)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-w-6xl"
        title="Customer Statement"
        description={
          statement
            ? `${statement.customer.customerCode} - ${statement.customer.name}`
            : customerLabel ?? 'Chronological ledger of invoices, returns, payments, and cheques.'
        }
      >
        {/* Filter & Export Controls */}
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-md border border-border bg-muted/30 p-3">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted-foreground">From</label>
              <Input
                type="date"
                className="h-8 w-36 text-xs"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted-foreground">To</label>
              <Input
                type="date"
                className="h-8 w-36 text-xs"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-1">
              <Button type="button" variant="ghost" size="sm" onClick={setPresetAllTime}>
                All Time
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={setPresetThisMonth}>
                This Month
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={setPresetThisYear}>
                This Year
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={!statement} onClick={handleExportExcel}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export Excel
            </Button>
            <Button type="button" variant="secondary" size="sm" disabled={!statement} onClick={handlePrint}>
              <Printer className="h-3.5 w-3.5" aria-hidden="true" /> Print
            </Button>
          </div>
        </div>

        {dateInvalid ? (
          <div className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            From date cannot be after To date.
          </div>
        ) : statementQuery.isLoading ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Loading customer statement...</p>
        ) : statementQuery.error ? (
          <div className="mt-4 flex items-center justify-between rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <span>{errorMessage(statementQuery.error)}</span>
            <Button variant="secondary" size="sm" onClick={() => void statementQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : statement ? (
          <div className="mt-4 space-y-6">
            {/* Summary Strip */}
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-md border border-border bg-card p-3">
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Opening (B/F)</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                  {formatMoney(statement.openingBalance, currency)}
                </div>
              </div>
              <div className="rounded-md border border-border bg-card p-3">
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Total Debit</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                  {formatMoney(statement.totalDebit, currency)}
                </div>
              </div>
              <div className="rounded-md border border-border bg-card p-3">
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Total Credit</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-success">
                  {formatMoney(statement.totalCredit, currency)}
                </div>
              </div>
              <div className="rounded-md border border-border bg-card p-3">
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Closing Balance (C/F)</div>
                <div className="mt-1 font-mono text-sm font-bold tabular-nums">
                  {formatMoney(statement.closingBalance, currency)}
                </div>
              </div>
            </div>

            {/* 1. Main Statement Ledger */}
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Statement Ledger ({statement.entries.length} transaction{statement.entries.length === 1 ? '' : 's'})
              </h3>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Particulars</th>
                      <th className="px-3 py-2 font-medium">Note</th>
                      <th className="px-3 py-2 text-right font-medium">Qty</th>
                      <th className="px-3 py-2 font-medium">Rcpt No</th>
                      <th className="px-3 py-2 text-right font-medium">Debit</th>
                      <th className="px-3 py-2 text-right font-medium">Credit</th>
                      <th className="px-3 py-2 text-right font-medium">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    <tr className="bg-muted/20 font-semibold">
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2">B/F</td>
                      <td className="px-3 py-2 text-muted-foreground">Opening Balance</td>
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2" />
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {formatMoney(statement.openingBalance)}
                      </td>
                    </tr>
                    {statement.entries.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">
                          No invoices, returns, or payments recorded in this period.
                        </td>
                      </tr>
                    ) : (
                      statement.entries.map((entry) => {
                        const debitNum = Number(entry.debit) || 0;
                        const creditNum = Number(entry.credit) || 0;
                        const isReturn = entry.type === 'credit_note' || entry.type === 'returned_cheque';
                        return (
                          <tr key={entry.id} className="hover:bg-muted/20">
                            <td className="whitespace-nowrap px-3 py-2 font-mono">{formatDate(entry.date)}</td>
                            <td className={`px-3 py-2 font-medium ${isReturn ? 'text-warning' : ''}`}>
                              {entry.particulars}
                            </td>
                            <td className="max-w-[220px] truncate px-3 py-2 text-muted-foreground" title={entry.note ?? ''}>
                              {entry.note ?? ''}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {formatQtyDisplay(entry.qty)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono text-muted-foreground">
                              {entry.rcptNo ?? ''}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                              {debitNum !== 0 ? formatMoney(entry.debit) : ''}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-success">
                              {creditNum !== 0 ? formatMoney(entry.credit) : ''}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-medium tabular-nums">
                              {formatMoney(entry.balance)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border bg-muted/40 font-semibold">
                      <td colSpan={5} className="px-3 py-2">
                        Total
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                        {formatMoney(statement.totalDebit)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-success">
                        {formatMoney(statement.totalCredit)}
                      </td>
                      <td className="px-3 py-2" />
                    </tr>
                    <tr className="border-t border-border bg-muted/50 font-bold">
                      <td colSpan={7} className="px-3 py-2">
                        C/F (Closing Balance)
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                        {formatMoney(statement.closingBalance, currency)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* 2. Order Details */}
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Order Details ({statement.orders.length})
              </h3>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Order / Invoice ID</th>
                      <th className="px-3 py-2 font-medium">Sales Rep</th>
                      <th className="px-3 py-2 text-right font-medium">Total</th>
                      <th className="px-3 py-2 text-right font-medium">Returns</th>
                      <th className="px-3 py-2 text-right font-medium">Paid</th>
                      <th className="px-3 py-2 text-right font-medium">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {statement.orders.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">
                          No invoices in this period.
                        </td>
                      </tr>
                    ) : (
                      statement.orders.map((o) => (
                        <tr key={o.invoiceId} className="hover:bg-muted/20">
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{formatDate(o.date)}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono font-medium">
                            {o.orderNo ? `${o.orderNo} / ${o.invoiceNo}` : o.invoiceNo}
                          </td>
                          <td className="px-3 py-2">{o.salesRepName ?? '-'}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                            {formatMoney(o.total)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-warning">
                            {Number(o.creditNotes) !== 0 ? formatMoney(o.creditNotes) : '-'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-success">
                            {formatMoney(o.paid)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-medium tabular-nums">
                            {formatMoney(o.balance)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border bg-muted/40 font-semibold">
                      <td colSpan={6} className="px-3 py-2">
                        Total Balance
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                        {formatMoney(statement.ordersTotalBalance, currency)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* 3. Cheque Details */}
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Cheque Details ({statement.cheques.length})
              </h3>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Chq No</th>
                      <th className="px-3 py-2 font-medium">Bank</th>
                      <th className="px-3 py-2 font-medium">Branch</th>
                      <th className="px-3 py-2 font-medium">Chq Date</th>
                      <th className="px-3 py-2 text-right font-medium">Amount</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {statement.cheques.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">
                          No cheque receipts in this period.
                        </td>
                      </tr>
                    ) : (
                      statement.cheques.map((c) => (
                        <tr key={c.paymentId} className="hover:bg-muted/20">
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{formatDate(c.date)}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono font-medium">{c.chequeNo ?? '-'}</td>
                          <td className="px-3 py-2">{c.bankName ?? '-'}</td>
                          <td className="px-3 py-2">{c.bankBranch ?? '-'}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">
                            {c.chequeDate ? formatDate(c.chequeDate) : '-'}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                            {formatMoney(c.amount)}
                          </td>
                          <td className="px-3 py-2">
                            <StatusBadge status={c.status} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border bg-muted/40 font-semibold">
                      <td colSpan={5} className="px-3 py-2">
                        Total Cheques
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                        {formatMoney(statement.chequesTotalAmount, currency)}
                      </td>
                      <td className="px-3 py-2" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* 4. Return Cheque Details */}
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Return Cheque Details ({statement.returnedCheques.length})
              </h3>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-left uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Ref No</th>
                      <th className="px-3 py-2 font-medium">Customer</th>
                      <th className="px-3 py-2 font-medium">Chq No</th>
                      <th className="px-3 py-2 text-right font-medium">Amount</th>
                      <th className="px-3 py-2 font-medium">Bank / Branch</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {statement.returnedCheques.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">
                          No returned cheques in this period.
                        </td>
                      </tr>
                    ) : (
                      statement.returnedCheques.map((r) => (
                        <tr key={r.paymentId} className="hover:bg-muted/20">
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{formatDate(r.date)}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{r.refNo}</td>
                          <td className="px-3 py-2">{r.customerName}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono font-medium">{r.chequeNo ?? '-'}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-destructive">
                            {formatMoney(r.amount)}
                          </td>
                          <td className="px-3 py-2">
                            {[r.bankName, r.bankBranch].filter(Boolean).join(' / ') || '-'}
                          </td>
                          <td className="px-3 py-2">
                            <StatusBadge status={r.status} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border bg-muted/40 font-semibold">
                      <td colSpan={4} className="px-3 py-2">
                        Total Returned Cheques
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-destructive">
                        {formatMoney(statement.returnedChequesTotalAmount, currency)}
                      </td>
                      <td colSpan={2} className="px-3 py-2" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
