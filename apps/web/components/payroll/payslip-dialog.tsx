'use client';

import * as React from 'react';
import { Badge, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { formatDate, formatDecimal, humanize } from '@/lib/utils';
import { formatMoney, monthName, type Payslip, type PayslipLine } from './types';

function LinesTable({ title, lines, currency }: { title: string; lines: PayslipLine[]; currency?: string }) {
  if (lines.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <div className="overflow-hidden rounded-md border border-border">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
              <th scope="col" className="px-3 py-1.5 font-medium">Item</th>
              <th scope="col" className="px-3 py-1.5 font-medium">Category</th>
              <th scope="col" className="px-3 py-1.5 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, idx) => (
              <tr key={`${l.code}-${idx}`} className="border-b border-border last:border-0">
                <td className="px-3 py-2">
                  <p className="font-medium">{l.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">
                    {l.code}
                    {l.ratePercent ? ` · ${formatDecimal(l.ratePercent)}%` : ''}
                    {l.base ? ` on ${formatMoney(l.base, currency)}` : ''}
                  </p>
                </td>
                <td className="px-3 py-2">
                  <Badge>{humanize(l.category)}</Badge>
                </td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">{formatMoney(l.amount, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PayslipDialog({
  payslip,
  currency,
  open,
  onOpenChange,
}: {
  payslip: Payslip | null;
  currency?: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  if (!payslip) return null;
  const cur = currency ?? payslip.run?.currency;
  const earnings = payslip.lines.filter((l) => l.kind === 'earning');
  const deductions = payslip.lines.filter((l) => l.kind === 'deduction');
  const employer = payslip.lines.filter((l) => l.kind === 'employer_contribution');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl"
        title={`Payslip ${payslip.payslipNo}`}
        description={
          payslip.run
            ? `${monthName(payslip.run.month)} ${payslip.run.year} · Pay date ${formatDate(payslip.run.payDate)}`
            : payslip.employee
              ? `${payslip.employee.fullName} (${payslip.employee.employeeNo})`
              : undefined
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
            <div>
              {payslip.employee ? (
                <p className="font-medium">
                  {payslip.employee.fullName} <span className="font-mono text-xs text-muted-foreground">({payslip.employee.employeeNo})</span>
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Working days: {payslip.workingDays} · Unpaid leave: {formatDecimal(payslip.unpaidLeaveDays)}d · OT: {payslip.overtimeMinutes}m
              </p>
            </div>
            {payslip.run ? <StatusBadge status={payslip.run.status} /> : null}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-4">
            <div className="rounded-md border border-border p-2.5">
              <p className="text-xs text-muted-foreground">Gross Pay</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums">{formatMoney(payslip.grossPay, cur)}</p>
            </div>
            <div className="rounded-md border border-border p-2.5">
              <p className="text-xs text-muted-foreground">Deductions</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-destructive">{formatMoney(payslip.totalDeductions, cur)}</p>
            </div>
            <div className="rounded-md border border-border p-2.5">
              <p className="text-xs text-muted-foreground">Net Pay</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-success">{formatMoney(payslip.netPay, cur)}</p>
            </div>
            <div className="rounded-md border border-border p-2.5">
              <p className="text-xs text-muted-foreground">Employer Contrib</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums">{formatMoney(payslip.employerContrib, cur)}</p>
            </div>
          </div>

          <LinesTable title="Earnings" lines={earnings} currency={cur} />
          <LinesTable title="Deductions & Employee Statutory" lines={deductions} currency={cur} />
          <LinesTable title="Employer Contributions" lines={employer} currency={cur} />
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
