'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';
import { AccountsFiscalTab } from '@/components/finance/accounts-fiscal-tab';
import { BankTaxTab } from '@/components/finance/bank-tax-tab';
import { JournalsPostingTab } from '@/components/finance/journals-posting-tab';
import { StatementsTab } from '@/components/finance/statements-tab';
import { SubledgerPaymentsTab } from '@/components/finance/subledger-payments-tab';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';

const FINANCE_PERMISSIONS = [
  'accounting.accounts.manage',
  'accounting.journals.create',
  'accounting.journals.post',
  'accounting.journals.reverse',
  'accounting.periods.close',
  'accounting.invoices.manage',
  'accounting.payments.manage',
  'accounting.bank.manage',
  'accounting.config.manage',
  'accounting.reports.view',
];

const TABS: TabDef[] = [
  { id: 'accounts', label: 'Chart of Accounts & Fiscal' },
  { id: 'journals', label: 'Journals & Posting Rules' },
  { id: 'subledger', label: 'AR/AP & Payments' },
  { id: 'bank-tax', label: 'Bank & Tax' },
  { id: 'statements', label: 'Financial Statements' },
];

const VALID_TABS = new Set(TABS.map((t) => t.id));

function FinanceContent() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const rawTab = sp.get('tab') ?? 'accounts';
  const tab = VALID_TABS.has(rawTab) ? rawTab : 'accounts';

  const setTab = (next: string) => {
    const params = new URLSearchParams(sp.toString());
    if (next === 'accounts') params.delete('tab');
    else params.set('tab', next);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <>
      <PageHeader
        title="Finance & Accounting"
        description="Double-entry general ledger, fiscal periods, automated posting rules, AR/AP subledger, bank reconciliation, tax codes, and financial statements."
      />
      <Tabs label="Finance sections" tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'accounts' ? (
        <div {...panelProps('accounts')}>
          <AccountsFiscalTab />
        </div>
      ) : null}
      {tab === 'journals' ? (
        <div {...panelProps('journals')}>
          <JournalsPostingTab />
        </div>
      ) : null}
      {tab === 'subledger' ? (
        <div {...panelProps('subledger')}>
          <SubledgerPaymentsTab />
        </div>
      ) : null}
      {tab === 'bank-tax' ? (
        <div {...panelProps('bank-tax')}>
          <BankTaxTab />
        </div>
      ) : null}
      {tab === 'statements' ? (
        <div {...panelProps('statements')}>
          <StatementsTab />
        </div>
      ) : null}
    </>
  );
}

export default function FinancePage() {
  return (
    <RequirePermission anyOf={FINANCE_PERMISSIONS}>
      <React.Suspense fallback={<PageSkeleton />}>
        <FinanceContent />
      </React.Suspense>
    </RequirePermission>
  );
}
