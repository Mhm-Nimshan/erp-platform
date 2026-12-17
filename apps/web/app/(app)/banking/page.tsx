'use client';

import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';
import { BankAccountsTab } from '@/components/banking/bank-accounts-tab';
import { CardPaymentsTab } from '@/components/banking/card-payments-tab';
import { CashDepositsTab } from '@/components/banking/cash-deposits-tab';
import { ChequesTab } from '@/components/banking/cheques-tab';
import { TransfersLedgerTab } from '@/components/banking/transfers-ledger-tab';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { buttonVariants } from '@/components/ui/button';
import { PageSkeleton } from '@/components/ui/states';
import { Tabs, panelProps, type TabDef } from '@/components/ui/tabs';

const TABS: TabDef[] = [
  { id: 'accounts', label: 'Company Accounts' },
  { id: 'cash-deposits', label: 'Cash Deposits' },
  { id: 'cheque-deposits', label: 'Cheque Deposits (In)' },
  { id: 'cheque-payments', label: 'Cheque Payments (Out)' },
  { id: 'cards', label: 'Card Payments' },
  { id: 'ledger', label: 'Transfers & Ledger' },
];

const VALID_TABS = new Set(TABS.map((t) => t.id));

function BankingContent() {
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
        title="Bank Management"
        description="Sri Lankan company bank accounts (CBSL / LankaPay SLIPS & CEFTS), cash deposits, cheque deposits & payments, PDC tracking, card settlements, and transfers."
        actions={
          <Link href="/finance?tab=bank-tax" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            Statements &amp; Reconciliation
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        }
      />
      <Tabs label="Banking sections" tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'accounts' ? (
        <div {...panelProps('accounts')}>
          <BankAccountsTab />
        </div>
      ) : null}
      {tab === 'cash-deposits' ? (
        <div {...panelProps('cash-deposits')}>
          <CashDepositsTab />
        </div>
      ) : null}
      {tab === 'cheque-deposits' ? (
        <div {...panelProps('cheque-deposits')}>
          <ChequesTab direction="incoming" />
        </div>
      ) : null}
      {tab === 'cheque-payments' ? (
        <div {...panelProps('cheque-payments')}>
          <ChequesTab direction="outgoing" />
        </div>
      ) : null}
      {tab === 'cards' ? (
        <div {...panelProps('cards')}>
          <CardPaymentsTab />
        </div>
      ) : null}
      {tab === 'ledger' ? (
        <div {...panelProps('ledger')}>
          <TransfersLedgerTab />
        </div>
      ) : null}
    </>
  );
}

export default function BankingPage() {
  return (
    <RequirePermission anyOf={['accounting.bank.manage']}>
      <React.Suspense fallback={<PageSkeleton />}>
        <BankingContent />
      </React.Suspense>
    </RequirePermission>
  );
}
