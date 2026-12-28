'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, Building2, Landmark, Plus, Trash2, Users } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { Field } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import type { BankAccount } from './types';

export const CHEQUE_STATUSES = ['pending', 'deposited', 'cleared', 'bounced', 'cancelled', 'endorsed'] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

export const CHEQUE_SOURCES = ['own', 'party'] as const;
export type ChequeSource = (typeof CHEQUE_SOURCES)[number];

export interface AvailablePartyCheque {
  key: string;
  sourceType: 'sales_payment' | 'fin_cheque';
  salesPaymentId: string | null;
  finChequeId: string | null;
  chequeNo: string;
  chequeDate: string;
  receivedDate: string;
  amount: string;
  currency: string;
  bankName: string | null;
  bankBranch: string | null;
  drawerName: string;
  drawerCode: string | null;
  drawerId: string | null;
  referenceNo: string | null;
  invoiceNo: string | null;
  isPostDated: boolean;
}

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
  chequeSource: ChequeSource;
  partyChequeKey: string;
  partyChequeSalesPaymentId: string;
  partyChequeId: string;
  partyDrawerName: string;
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
    chequeSource: init?.chequeSource ?? 'own',
    partyChequeKey: init?.partyChequeKey ?? '',
    partyChequeSalesPaymentId: init?.partyChequeSalesPaymentId ?? '',
    partyChequeId: init?.partyChequeId ?? '',
    partyDrawerName: init?.partyDrawerName ?? '',
    amount: init?.amount ?? '',
    chequeNo: init?.chequeNo ?? '',
    chequeDate: init?.chequeDate ?? todayIso(),
    bankAccountId: init?.bankAccountId ?? '',
    bankName: init?.bankName ?? '',
    bankBranch: init?.bankBranch ?? '',
    chequeStatus: init?.chequeStatus ?? 'pending',
  };
}

export function makePartyChequeDraft(pc: AvailablePartyCheque): ChequeDraft {
  return makeChequeDraft({
    chequeSource: 'party',
    partyChequeKey: pc.key,
    partyChequeSalesPaymentId: pc.salesPaymentId ?? '',
    partyChequeId: pc.finChequeId ?? '',
    partyDrawerName: pc.drawerName,
    amount: pc.amount,
    chequeNo: pc.chequeNo,
    chequeDate: pc.chequeDate,
    bankAccountId: '',
    bankName: pc.bankName ?? '',
    bankBranch: pc.bankBranch ?? '',
    chequeStatus: 'endorsed',
  });
}

export function sumChequeDrafts(cheques: readonly ChequeDraft[]): number {
  return cheques.reduce((acc, c) => {
    const n = Number(c.amount);
    return Number.isFinite(n) && n > 0 ? acc + n : acc;
  }, 0);
}

export function toChequesPayload(cheques: readonly ChequeDraft[]) {
  return cheques.map((c) =>
    c.chequeSource === 'party'
      ? {
          chequeSource: 'party' as const,
          partyChequeSalesPaymentId: c.partyChequeSalesPaymentId || undefined,
          partyChequeId: c.partyChequeId || undefined,
          amount: c.amount.trim() || undefined,
          chequeNo: c.chequeNo.trim() || undefined,
          chequeDate: c.chequeDate || undefined,
          bankName: c.bankName.trim() || undefined,
          bankBranch: c.bankBranch.trim() || undefined,
          chequeStatus: 'endorsed' as const,
        }
      : {
          chequeSource: 'own' as const,
          amount: c.amount.trim(),
          chequeNo: c.chequeNo.trim(),
          chequeDate: c.chequeDate || undefined,
          bankAccountId: c.bankAccountId || undefined,
          bankName: c.bankName.trim() || undefined,
          bankBranch: c.bankBranch.trim() || undefined,
          chequeStatus: c.chequeStatus || 'pending',
        },
  );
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
    case 'endorsed':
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
  enablePartyCheques = false,
  partyCheques = [],
}: {
  idPrefix: string;
  cheques: ChequeDraft[];
  onChange: (next: ChequeDraft[]) => void;
  direction?: 'receivable' | 'payable';
  currency?: string;
  maxBalance?: number | null;
  defaultDate?: string;
  enablePartyCheques?: boolean;
  partyCheques?: readonly AvailablePartyCheque[];
}) {
  const bankAccounts = useBankAccountsLookup(true);
  const total = sumChequeDrafts(cheques);
  const exceeds = maxBalance !== undefined && maxBalance !== null && total > maxBalance + 0.0001;

  const eligiblePartyCheques = React.useMemo(() => {
    if (!enablePartyCheques) return [];
    if (!currency) return partyCheques;
    return partyCheques.filter((p) => p.currency === currency);
  }, [enablePartyCheques, partyCheques, currency]);

  const selectedPartyKeys = React.useMemo(
    () => new Set(cheques.map((c) => c.partyChequeKey).filter(Boolean)),
    [cheques],
  );

  const partyCount = cheques.filter((c) => c.chequeSource === 'party').length;
  const ownCount = cheques.length - partyCount;

  const updateRow = (key: string, patch: Partial<ChequeDraft>) => {
    onChange(cheques.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  };

  const switchRowSource = (row: ChequeDraft, nextSource: ChequeSource) => {
    if (row.chequeSource === nextSource) return;
    if (nextSource === 'party') {
      updateRow(row.key, {
        chequeSource: 'party',
        partyChequeKey: '',
        partyChequeSalesPaymentId: '',
        partyChequeId: '',
        partyDrawerName: '',
        bankAccountId: '',
        bankName: '',
        bankBranch: '',
        chequeNo: '',
        amount: '',
        chequeStatus: 'endorsed',
      });
    } else {
      updateRow(row.key, {
        chequeSource: 'own',
        partyChequeKey: '',
        partyChequeSalesPaymentId: '',
        partyChequeId: '',
        partyDrawerName: '',
        bankAccountId: '',
        bankName: '',
        bankBranch: '',
        chequeNo: '',
        chequeDate: defaultDate || todayIso(),
        amount: '',
        chequeStatus: 'pending',
      });
    }
  };

  const pickPartyCheque = (rowKey: string, partyKey: string) => {
    const found = eligiblePartyCheques.find((p) => p.key === partyKey);
    if (!found) {
      updateRow(rowKey, {
        partyChequeKey: '',
        partyChequeSalesPaymentId: '',
        partyChequeId: '',
        partyDrawerName: '',
        amount: '',
        chequeNo: '',
        chequeDate: defaultDate || todayIso(),
        bankName: '',
        bankBranch: '',
      });
      return;
    }
    updateRow(rowKey, {
      chequeSource: 'party',
      partyChequeKey: found.key,
      partyChequeSalesPaymentId: found.salesPaymentId ?? '',
      partyChequeId: found.finChequeId ?? '',
      partyDrawerName: found.drawerName,
      amount: found.amount,
      chequeNo: found.chequeNo,
      chequeDate: found.chequeDate,
      bankAccountId: '',
      bankName: found.bankName ?? '',
      bankBranch: found.bankBranch ?? '',
      chequeStatus: 'endorsed',
    });
  };

  const addCheque = (source: ChequeSource = 'own') => {
    const prev = cheques[cheques.length - 1];
    const remaining =
      maxBalance !== undefined && maxBalance !== null ? Math.max(0, maxBalance - total) : 0;
    onChange([
      ...cheques,
      makeChequeDraft({
        chequeSource: source,
        amount: source === 'own' && remaining > 0 ? remaining.toFixed(2) : '',
        chequeDate: prev?.chequeDate || defaultDate || todayIso(),
        bankAccountId: source === 'own' ? (prev?.chequeSource === 'own' ? prev.bankAccountId : '') : '',
        bankName: source === 'own' ? (prev?.chequeSource === 'own' ? prev.bankName : '') : '',
        bankBranch: source === 'own' ? (prev?.chequeSource === 'own' ? prev.bankBranch : '') : '',
        chequeStatus: source === 'party' ? 'endorsed' : 'pending',
      }),
    ]);
  };

  const splitEvenly = () => {
    if (!maxBalance || maxBalance <= 0 || cheques.length === 0) return;
    const ownRows = cheques.filter((c) => c.chequeSource === 'own');
    if (ownRows.length === 0) return;
    const partyTotal = cheques
      .filter((c) => c.chequeSource === 'party')
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
    const remaining = Math.max(0, maxBalance - partyTotal);
    const n = ownRows.length;
    const base = Math.floor((remaining / n) * 100) / 100;
    const last = Number((remaining - base * (n - 1)).toFixed(2));
    let ownIdx = 0;
    onChange(
      cheques.map((c) => {
        if (c.chequeSource === 'party') return c;
        const val = ownIdx === n - 1 ? last : base;
        ownIdx += 1;
        return { ...c, amount: val.toFixed(2) };
      }),
    );
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
          {direction === 'receivable'
            ? 'Cheque Schedule (Received)'
            : enablePartyCheques
              ? 'Cheque Schedule (Own / Party Cheques)'
              : 'Cheque Schedule (Issued)'}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {ownCount > 1 && maxBalance && maxBalance > 0 ? (
            <Button type="button" variant="ghost" size="sm" onClick={splitEvenly}>
              Split evenly
            </Button>
          ) : null}
          {enablePartyCheques ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={eligiblePartyCheques.length === 0}
              onClick={() => addCheque('party')}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" /> + Party cheque ({eligiblePartyCheques.length})
            </Button>
          ) : null}
          <Button type="button" variant="secondary" size="sm" onClick={() => addCheque('own')}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {enablePartyCheques ? '+ Own cheque' : 'Add cheque'}
          </Button>
        </div>
      </div>

      <div className="max-h-80 space-y-3 overflow-y-auto pr-1">
        {cheques.map((chq, idx) => {
          const isParty = enablePartyCheques && chq.chequeSource === 'party';
          const selectedParty = isParty
            ? eligiblePartyCheques.find((p) => p.key === chq.partyChequeKey) ?? null
            : null;

          return (
            <div
              key={chq.key}
              className={`space-y-2.5 rounded-md border p-3 ${
                isParty ? 'border-primary/40 bg-primary/[0.03]' : 'border-border bg-background'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">Cheque #{idx + 1}</span>
                  {enablePartyCheques ? (
                    <div className="inline-flex rounded-md border border-border bg-muted/50 p-0.5 text-[11px]">
                      <button
                        type="button"
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          !isParty
                            ? 'bg-background text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                        onClick={() => switchRowSource(chq, 'own')}
                      >
                        Own Cheque
                      </button>
                      <button
                        type="button"
                        className={`rounded px-2 py-0.5 font-medium transition-colors ${
                          isParty
                            ? 'bg-primary text-primary-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                        onClick={() => switchRowSource(chq, 'party')}
                      >
                        Party Cheque ({eligiblePartyCheques.length})
                      </button>
                    </div>
                  ) : null}
                </div>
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

              {isParty ? (
                <div className="space-y-2.5">
                  <Field label="Select undeposited customer party cheque" htmlFor={`${idPrefix}-chq-${idx}-party`} required>
                    <Select
                      id={`${idPrefix}-chq-${idx}-party`}
                      required
                      value={chq.partyChequeKey}
                      onChange={(e) => pickPartyCheque(chq.key, e.target.value)}
                    >
                      <option value="">
                        {eligiblePartyCheques.length === 0
                          ? `No undeposited party cheques available${currency ? ` in ${currency}` : ''}`
                          : 'Choose a customer cheque in hand...'}
                      </option>
                      {eligiblePartyCheques.map((pc) => {
                        const takenElsewhere =
                          selectedPartyKeys.has(pc.key) && chq.partyChequeKey !== pc.key;
                        return (
                          <option key={pc.key} value={pc.key} disabled={takenElsewhere}>
                            #{pc.chequeNo} · {pc.drawerName} · {pc.currency} {formatDecimal(pc.amount)} ·{' '}
                            {formatDate(pc.chequeDate)}
                            {pc.bankName ? ` (${pc.bankName})` : ''}
                            {takenElsewhere ? ' [Already selected]' : ''}
                          </option>
                        );
                      })}
                    </Select>
                  </Field>

                  {selectedParty ? (
                    <div className="rounded-md border border-primary/25 bg-background px-3 py-2 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <ArrowRightLeft className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          <span className="font-mono font-semibold">#{selectedParty.chequeNo}</span>
                          <Badge tone="info">Party Cheque</Badge>
                          {selectedParty.isPostDated ? <Badge tone="warning">PDC</Badge> : null}
                        </div>
                        <span className="font-mono font-semibold text-foreground">
                          {selectedParty.currency} {formatDecimal(selectedParty.amount)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
                        <span>
                          Customer: <strong className="font-medium text-foreground">{selectedParty.drawerName}</strong>
                          {selectedParty.invoiceNo ? ` · Inv ${selectedParty.invoiceNo}` : ''}
                          {selectedParty.referenceNo ? ` (${selectedParty.referenceNo})` : ''}
                        </span>
                        <span>
                          {selectedParty.bankName ?? 'Bank N/A'}
                          {selectedParty.bankBranch ? ` · ${selectedParty.bankBranch}` : ''} · Due{' '}
                          {formatDate(selectedParty.chequeDate)}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                <>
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
                        {CHEQUE_STATUSES.filter((s) => s !== 'endorsed').map((s) => (
                          <option key={s} value={s}>
                            {humanize(s)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs">
        <span className="text-muted-foreground">
          {cheques.length} cheque{cheques.length === 1 ? '' : 's'} total
          {enablePartyCheques && partyCount > 0
            ? ` (${partyCount} party${ownCount > 0 ? `, ${ownCount} own` : ''})`
            : ''}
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
  chequeSource,
  partyDrawerName,
  endorsedToSupplierName,
  bankName,
  bankBranch,
  reference,
}: {
  method: string;
  chequeNo?: string | null;
  chequeDate?: string | null;
  chequeStatus?: string | null;
  chequeSource?: string | null;
  partyDrawerName?: string | null;
  endorsedToSupplierName?: string | null;
  bankName?: string | null;
  bankBranch?: string | null;
  reference?: string | null;
}) {
  if (method === 'cheque') {
    return (
      <div className="space-y-0.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono font-medium">#{chequeNo ?? '-'}</span>
          {chequeSource === 'party' ? <Badge tone="info">Party</Badge> : null}
          {chequeSource === 'own' ? <Badge tone="neutral">Own</Badge> : null}
          {chequeStatus ? <Badge tone={chequeStatusTone(chequeStatus)}>{humanize(chequeStatus)}</Badge> : null}
        </div>
        <div className="text-muted-foreground">
          {bankName ?? '-'}
          {bankBranch ? ` · ${bankBranch}` : ''}
          {chequeDate ? ` · ${formatDate(chequeDate)}` : ''}
        </div>
        {chequeSource === 'party' && partyDrawerName ? (
          <div className="text-[11px] text-primary">From: {partyDrawerName}</div>
        ) : null}
        {endorsedToSupplierName ? (
          <div className="text-[11px] text-primary">Endorsed → {endorsedToSupplierName}</div>
        ) : null}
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
