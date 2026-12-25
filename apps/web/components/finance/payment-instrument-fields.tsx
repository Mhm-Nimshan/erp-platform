'use client';

import { useQuery } from '@tanstack/react-query';
import { Building2, Landmark, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { Field } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import type { BankAccount } from './types';

export const CHEQUE_STATUSES = ['pending', 'deposited', 'cleared', 'bounced', 'cancelled'] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

export interface PaymentInstrumentValue {
  bankAccountId: string;
  bankName: string;
  bankBranch: string;
  chequeNo: string;
  chequeDate: string;
  chequeStatus: ChequeStatus | '';
}

export interface ChequeDraft {
  key: string;
  amount: string;
  chequeNo: string;
  chequeDate: string;
  bankAccountId: string;
  bankName: string;
  bankBranch: string;
  chequeStatus: ChequeStatus;
}

export function makeChequeDraft(init?: Partial<Omit<ChequeDraft, 'key'>>): ChequeDraft {
  const key =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`;
  return {
    key,
    amount: init?.amount ?? '',
    chequeNo: init?.chequeNo ?? '',
    chequeDate: init?.chequeDate ?? todayIso(),
    bankAccountId: init?.bankAccountId ?? '',
    bankName: init?.bankName ?? '',
    bankBranch: init?.bankBranch ?? '',
    chequeStatus: init?.chequeStatus ?? 'pending',
  };
}

export function sumChequeDrafts(cheques: readonly ChequeDraft[]): number {
  return cheques.reduce((acc, c) => {
    const n = Number(c.amount);
    return Number.isFinite(n) && n > 0 ? acc + n : acc;
  }, 0);
}

export function toChequesPayload(cheques: readonly ChequeDraft[]) {
  return cheques.map((c) => ({
    amount: c.amount.trim(),
    chequeNo: c.chequeNo.trim(),
    chequeDate: c.chequeDate || undefined,
    bankAccountId: c.bankAccountId || undefined,
    bankName: c.bankName.trim() || undefined,
    bankBranch: c.bankBranch.trim() || undefined,
    chequeStatus: c.chequeStatus || 'pending',
  }));
}

export function emptyPaymentInstrument(defaultDate?: string): PaymentInstrumentValue {
  return {
    bankAccountId: '',
    bankName: '',
    bankBranch: '',
    chequeNo: '',
    chequeDate: defaultDate ?? todayIso(),
    chequeStatus: 'pending',
  };
}

export function useBankAccountsLookup(enabled = true) {
  const { can } = useSession();
  const allowed = enabled && can('accounting.bank.manage');
  return useQuery({
    queryKey: ['finance', 'bank-accounts', 'payment-lookup'],
    enabled: allowed,
    queryFn: async () => (await listOf<BankAccount>('/finance/bank-accounts', { pageSize: 100, isActive: 'true', sort: 'name' })).items,
  });
}

export function chequeStatusTone(status: string | null | undefined): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'cleared':
      return 'success';
    case 'deposited':
      return 'info';
    case 'pending':
      return 'warning';
    case 'bounced':
    case 'cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function PaymentInstrumentFields({
  idPrefix,
  method,
  value,
  onChange,
  direction = 'payable',
}: {
  idPrefix: string;
  method: string;
  value: PaymentInstrumentValue;
  onChange: (next: PaymentInstrumentValue) => void;
  direction?: 'receivable' | 'payable';
}) {
  const showBank = method === 'cheque' || method === 'bank_transfer' || method === 'card';
  const isCheque = method === 'cheque';
  const bankAccounts = useBankAccountsLookup(showBank);

  if (!showBank) return null;

  const handleBankAccountPick = (accountId: string) => {
    const found = (bankAccounts.data ?? []).find((b) => b.id === accountId);
    onChange({
      ...value,
      bankAccountId: accountId,
      bankName: found ? found.bankName : value.bankName,
      bankBranch: found ? (found.branchName ?? '') : value.bankBranch,
    });
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {isCheque ? <Landmark className="h-3.5 w-3.5" aria-hidden="true" /> : <Building2 className="h-3.5 w-3.5" aria-hidden="true" />}
        {isCheque
          ? direction === 'receivable'
            ? 'Cheque Details (Received)'
            : 'Cheque Details (Issued)'
          : 'Bank Details'}
      </div>

      {(bankAccounts.data?.length ?? 0) > 0 ? (
        <Field
          label={direction === 'receivable' ? 'Deposit bank account (optional)' : 'Company bank account (optional)'}
          htmlFor={`${idPrefix}-bank-acct`}
        >
          <Select
            id={`${idPrefix}-bank-acct`}
            value={value.bankAccountId}
            onChange={(e) => handleBankAccountPick(e.target.value)}
          >
            <option value="">Select company bank account...</option>
            {(bankAccounts.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} — {b.bankName}
                {b.branchName ? ` (${b.branchName})` : ''} · {b.accountNumberMasked}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Bank name" htmlFor={`${idPrefix}-bank-name`} required={isCheque}>
          <Input
            id={`${idPrefix}-bank-name`}
            required={isCheque}
            placeholder="e.g. Commercial Bank, BOC, Sampath Bank"
            value={value.bankName}
            onChange={(e) => onChange({ ...value, bankName: e.target.value })}
          />
        </Field>
        <Field label="Bank branch" htmlFor={`${idPrefix}-bank-branch`}>
          <Input
            id={`${idPrefix}-bank-branch`}
            placeholder="e.g. Colombo Main"
            value={value.bankBranch}
            onChange={(e) => onChange({ ...value, bankBranch: e.target.value })}
          />
        </Field>
      </div>

      {isCheque ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Cheque number" htmlFor={`${idPrefix}-cheque-no`} required>
            <Input
              id={`${idPrefix}-cheque-no`}
              required
              className="font-mono"
              placeholder="e.g. 004512"
              value={value.chequeNo}
              onChange={(e) => onChange({ ...value, chequeNo: e.target.value })}
            />
          </Field>
          <Field label="Cheque date" htmlFor={`${idPrefix}-cheque-date`} required>
            <Input
              id={`${idPrefix}-cheque-date`}
              type="date"
              required
              value={value.chequeDate}
              onChange={(e) => onChange({ ...value, chequeDate: e.target.value })}
            />
          </Field>
          <Field label="Cheque status" htmlFor={`${idPrefix}-cheque-status`} required>
            <Select
              id={`${idPrefix}-cheque-status`}
              required
              value={value.chequeStatus || 'pending'}
              onChange={(e) => onChange({ ...value, chequeStatus: e.target.value as ChequeStatus })}
            >
              {CHEQUE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}
    </div>
  );
}

export function ChequeListEditor({
  idPrefix,
  cheques,
  onChange,
  direction = 'payable',
  currency,
  maxBalance,
  defaultDate,
}: {
  idPrefix: string;
  cheques: ChequeDraft[];
  onChange: (next: ChequeDraft[]) => void;
  direction?: 'receivable' | 'payable';
  currency?: string;
  maxBalance?: number | null;
  defaultDate?: string;
}) {
  const bankAccounts = useBankAccountsLookup(true);
  const total = sumChequeDrafts(cheques);
  const exceeds = maxBalance !== undefined && maxBalance !== null && total > maxBalance + 0.0001;

  const updateRow = (key: string, patch: Partial<ChequeDraft>) => {
    onChange(cheques.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  };

  const addCheque = () => {
    const prev = cheques[cheques.length - 1];
    const remaining =
      maxBalance !== undefined && maxBalance !== null ? Math.max(0, maxBalance - total) : 0;
    onChange([
      ...cheques,
      makeChequeDraft({
        amount: remaining > 0 ? remaining.toFixed(2) : '',
        chequeDate: prev?.chequeDate || defaultDate || todayIso(),
        bankAccountId: prev?.bankAccountId ?? '',
        bankName: prev?.bankName ?? '',
        bankBranch: prev?.bankBranch ?? '',
        chequeStatus: 'pending',
      }),
    ]);
  };

  const splitEvenly = () => {
    if (!maxBalance || maxBalance <= 0 || cheques.length === 0) return;
    const n = cheques.length;
    const base = Math.floor((maxBalance / n) * 100) / 100;
    const last = Number((maxBalance - base * (n - 1)).toFixed(2));
    onChange(
      cheques.map((c, idx) => ({
        ...c,
        amount: (idx === n - 1 ? last : base).toFixed(2),
      })),
    );
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
          {direction === 'receivable' ? 'Cheque Schedule (Received)' : 'Cheque Schedule (Issued)'}
        </div>
        <div className="flex items-center gap-1.5">
          {cheques.length > 1 && maxBalance && maxBalance > 0 ? (
            <Button type="button" variant="ghost" size="sm" onClick={splitEvenly}>
              Split evenly
            </Button>
          ) : null}
          <Button type="button" variant="secondary" size="sm" onClick={addCheque}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add cheque
          </Button>
        </div>
      </div>

      <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
        {cheques.map((chq, idx) => (
          <div key={chq.key} className="space-y-2.5 rounded-md border border-border bg-background p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Cheque #{idx + 1}</span>
              {cheques.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove cheque ${idx + 1}`}
                  onClick={() => onChange(cheques.filter((c) => c.key !== chq.key))}
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                </Button>
              ) : null}
            </div>

            {(bankAccounts.data?.length ?? 0) > 0 ? (
              <Field
                label={direction === 'receivable' ? 'Deposit bank account (optional)' : 'Company bank account (optional)'}
                htmlFor={`${idPrefix}-chq-${idx}-ba`}
              >
                <Select
                  id={`${idPrefix}-chq-${idx}-ba`}
                  value={chq.bankAccountId}
                  onChange={(e) => {
                    const accountId = e.target.value;
                    const found = (bankAccounts.data ?? []).find((b) => b.id === accountId);
                    updateRow(chq.key, {
                      bankAccountId: accountId,
                      bankName: found ? found.bankName : chq.bankName,
                      bankBranch: found ? (found.branchName ?? '') : chq.bankBranch,
                    });
                  }}
                >
                  <option value="">Select company bank account...</option>
                  {(bankAccounts.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} — {b.bankName}
                      {b.branchName ? ` (${b.branchName})` : ''} · {b.accountNumberMasked}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}

            <div className="grid gap-2.5 sm:grid-cols-2">
              <Field label="Bank name" htmlFor={`${idPrefix}-chq-${idx}-bank`} required>
                <Input
                  id={`${idPrefix}-chq-${idx}-bank`}
                  required
                  placeholder="e.g. Commercial Bank, BOC"
                  value={chq.bankName}
                  onChange={(e) => updateRow(chq.key, { bankName: e.target.value })}
                />
              </Field>
              <Field label="Bank branch" htmlFor={`${idPrefix}-chq-${idx}-branch`}>
                <Input
                  id={`${idPrefix}-chq-${idx}-branch`}
                  placeholder="e.g. Colombo Main"
                  value={chq.bankBranch}
                  onChange={(e) => updateRow(chq.key, { bankBranch: e.target.value })}
                />
              </Field>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-4">
              <Field label="Cheque #" htmlFor={`${idPrefix}-chq-${idx}-no`} required>
                <Input
                  id={`${idPrefix}-chq-${idx}-no`}
                  required
                  className="font-mono"
                  placeholder="004512"
                  value={chq.chequeNo}
                  onChange={(e) => updateRow(chq.key, { chequeNo: e.target.value })}
                />
              </Field>
              <Field label="Cheque date" htmlFor={`${idPrefix}-chq-${idx}-date`} required>
                <Input
                  id={`${idPrefix}-chq-${idx}-date`}
                  type="date"
                  required
                  value={chq.chequeDate}
                  onChange={(e) => updateRow(chq.key, { chequeDate: e.target.value })}
                />
              </Field>
              <Field label="Amount" htmlFor={`${idPrefix}-chq-${idx}-amt`} required>
                <Input
                  id={`${idPrefix}-chq-${idx}-amt`}
                  required
                  className="font-mono"
                  placeholder="0.00"
                  value={chq.amount}
                  onChange={(e) => updateRow(chq.key, { amount: e.target.value })}
                />
              </Field>
              <Field label="Status" htmlFor={`${idPrefix}-chq-${idx}-status`} required>
                <Select
                  id={`${idPrefix}-chq-${idx}-status`}
                  required
                  value={chq.chequeStatus}
                  onChange={(e) => updateRow(chq.key, { chequeStatus: e.target.value as ChequeStatus })}
                >
                  {CHEQUE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs">
        <span className="text-muted-foreground">
          {cheques.length} cheque{cheques.length === 1 ? '' : 's'} total
        </span>
        <div className="flex items-center gap-2">
          <span className={`font-mono font-semibold ${exceeds ? 'text-destructive' : ''}`}>
            {currency ? `${currency} ` : ''}
            {formatDecimal(total.toFixed(2))}
          </span>
          {exceeds && maxBalance !== undefined && maxBalance !== null ? (
            <span className="text-warning">
              (overpaid by {currency ? `${currency} ` : ''}
              {formatDecimal((total - maxBalance).toFixed(2))})
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function ChequeBankCell({
  method,
  chequeNo,
  chequeDate,
  chequeStatus,
  bankName,
  bankBranch,
  reference,
}: {
  method: string;
  chequeNo?: string | null;
  chequeDate?: string | null;
  chequeStatus?: string | null;
  bankName?: string | null;
  bankBranch?: string | null;
  reference?: string | null;
}) {
  if (method === 'cheque') {
    return (
      <div className="space-y-0.5 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="font-mono font-medium">#{chequeNo ?? '-'}</span>
          {chequeStatus ? <Badge tone={chequeStatusTone(chequeStatus)}>{humanize(chequeStatus)}</Badge> : null}
        </div>
        <div className="text-muted-foreground">
          {bankName ?? '-'}
          {bankBranch ? ` · ${bankBranch}` : ''}
          {chequeDate ? ` · ${formatDate(chequeDate)}` : ''}
        </div>
      </div>
    );
  }
  if (bankName) {
    return (
      <div className="space-y-0.5 text-xs">
        <div className="font-medium">
          {bankName}
          {bankBranch ? ` · ${bankBranch}` : ''}
        </div>
        {reference ? <div className="font-mono text-muted-foreground">{reference}</div> : null}
      </div>
    );
  }
  return <span className="font-mono text-xs text-muted-foreground">{reference ?? '-'}</span>;
}
