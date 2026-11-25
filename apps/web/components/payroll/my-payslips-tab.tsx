'use client';

import { useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { ApiError, listOf } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { PayslipDialog } from './payslip-dialog';
import { formatMoney, monthName, type Payslip } from './types';

export function MyPayslipsTab() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = React.useState<string>('');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25 });
  const [selected, setSelected] = React.useState<Payslip | null>(null);

  const payslipsQuery = useQuery({
    queryKey: ['payroll', 'my-payslips', tableQuery, year],
    queryFn: async () =>
      listOf<Payslip>('/payroll/my-payslips', {
        ...tableQuery,
        year: year ? Number(year) : undefined,
      }),
  });

  if (payslipsQuery.error instanceof ApiError && payslipsQuery.error.code === 'NO_EMPLOYEE_RECORD') {
    return (
      <Card>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Your login is not linked to an employee record, so personal payslips are unavailable. Ask HR to link your employee profile.
          </p>
        </CardContent>
      </Card>
    );
  }

  const items = payslipsQuery.data?.items ?? [];
  const latest = items[0];

  const columns: Column<Payslip>[] = [
    { key: 'payslipNo', header: 'Payslip No', cell: (p) => <span className="font-mono text-xs font-medium">{p.payslipNo}</span> },
    {
      key: 'period',
      header: 'Period',
      cell: (p) => (p.run ? `${monthName(p.run.month)} ${p.run.year}` : '-'),
    },
    { key: 'payDate', header: 'Pay Date', cell: (p) => (p.run ? formatDate(p.run.payDate) : '-') },
    { key: 'gross', header: 'Gross Pay', cell: (p) => <span className="tabular-nums">{formatMoney(p.grossPay, p.run?.currency)}</span> },
    { key: 'deductions', header: 'Deductions', cell: (p) => <span className="tabular-nums text-destructive">{formatMoney(p.totalDeductions, p.run?.currency)}</span> },
    { key: 'net', header: 'Net Pay', cell: (p) => <span className="font-semibold tabular-nums text-success">{formatMoney(p.netPay, p.run?.currency)}</span> },
    { key: 'status', header: 'Status', cell: (p) => (p.run ? <StatusBadge status={p.run.status} /> : '-') },
    {
      key: 'actions',
      header: '',
      className: 'w-28 text-right',
      cell: (p) => (
        <Button size="sm" variant="secondary" onClick={() => setSelected(p)}>
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          Details
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Total Payslips</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{payslipsQuery.data?.meta.total ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Latest Gross Pay</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">
              {latest ? formatMoney(latest.grossPay, latest.run?.currency) : '-'}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Latest Net Pay</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-success">
              {latest ? formatMoney(latest.netPay, latest.run?.currency) : '-'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>My Payslips</CardTitle>
            <CardDescription>Approved and paid payslips with full earnings, deductions, and statutory breakdown.</CardDescription>
          </div>
          <Select
            aria-label="Filter payslips by year"
            className="h-8 w-32"
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setTableQuery((q) => ({ ...q, page: 1 }));
            }}
          >
            <option value="">All years</option>
            {[currentYear + 1, currentYear, currentYear - 1, currentYear - 2].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </Select>
        </CardHeader>
        <DataTable
          columns={columns}
          rows={payslipsQuery.data?.items}
          meta={payslipsQuery.data?.meta}
          query={tableQuery}
          onQueryChange={(p) => setTableQuery((q) => ({ ...q, ...p }))}
          loading={payslipsQuery.isPending}
          error={payslipsQuery.error}
          onRetry={() => void payslipsQuery.refetch()}
          rowKey={(p) => p.id}
          caption="My payslips"
          emptyTitle="No payslips available yet"
          emptyDescription="Payslips appear here once payroll runs are approved or paid."
        />
      </Card>

      <PayslipDialog payslip={selected} open={!!selected} onOpenChange={(o) => !o && setSelected(null)} />
    </div>
  );
}
