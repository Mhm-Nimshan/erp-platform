'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Star, Trash2, Users } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, formatMoney, humanize } from '@/lib/utils';
import { SUPPLIER_STATUSES, type Supplier, type SupplierContact, type SupplierStatus } from './types';

interface SupplierFormState {
  name: string;
  category: string;
  registrationNo: string;
  taxId: string;
  email: string;
  phone: string;
  address: string;
  paymentTermDays: string;
  currency: string;
  openingBalance: string;
  openingBalanceDate: string;
  status: SupplierStatus;
}

const EMPTY_SUPPLIER: SupplierFormState = {
  name: '',
  category: '',
  registrationNo: '',
  taxId: '',
  email: '',
  phone: '',
  address: '',
  paymentTermDays: '30',
  currency: 'USD',
  openingBalance: '0.00',
  openingBalanceDate: '',
  status: 'active',
};

const SIGNED_DECIMAL_RE = /^-?\d{1,15}(\.\d{1,4})?$/;

function toMoneyInput(v: string | null | undefined): string {
  const trimmed = formatDecimal(v);
  if (trimmed === '-' || trimmed === '') return '0.00';
  const [whole, frac] = trimmed.split('.');
  if (frac === undefined) return `${whole}.00`;
  if (frac.length === 1) return `${whole}.${frac}0`;
  return trimmed;
}

interface ContactFormState {
  name: string;
  role: string;
  email: string;
  phone: string;
  isPrimary: boolean;
}

const EMPTY_CONTACT: ContactFormState = {
  name: '',
  role: '',
  email: '',
  phone: '',
  isPrimary: false,
};

export function SuppliersTab() {
  const { can } = useSession();
  const canManage = can('procurement.suppliers.manage');
  const qc = useQueryClient();
  const toast = useToast();

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: 'name' });
  const [q, setQ] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Supplier | null>(null);
  const [form, setForm] = React.useState<SupplierFormState>(EMPTY_SUPPLIER);
  const [formError, setFormError] = React.useState<string | null>(null);

  const [contactsTargetId, setContactsTargetId] = React.useState<string | null>(null);
  const [contactForm, setContactForm] = React.useState<ContactFormState>(EMPTY_CONTACT);
  const [contactError, setContactError] = React.useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<Supplier | null>(null);

  const list = useQuery({
    queryKey: ['procurement', 'suppliers', query, q, statusFilter],
    queryFn: () =>
      apiRequest<Supplier[], PageMeta>('/procurement/suppliers', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          q: q || undefined,
          status: statusFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const contactsSupplier = React.useMemo(
    () => list.data?.data.find((s) => s.id === contactsTargetId) ?? null,
    [list.data, contactsTargetId],
  );

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['procurement', 'suppliers'] });
    void qc.invalidateQueries({ queryKey: ['procurement', 'lookup', 'suppliers'] });
  };

  const saveSupplier = useMutation({
    mutationFn: async () => {
      const termDays = Number(form.paymentTermDays);
      if (Number.isNaN(termDays) || termDays < 0 || termDays > 365) {
        throw new Error('Payment term days must be a whole number between 0 and 365');
      }
      const currency = form.currency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) {
        throw new Error('Currency must be a 3-letter uppercase ISO code (e.g. USD)');
      }
      const openingBalance = form.openingBalance.trim() || '0';
      if (!SIGNED_DECIMAL_RE.test(openingBalance)) {
        throw new Error('Opening balance must be a valid number with up to 4 decimal places');
      }
      const openingBalanceDate = form.openingBalanceDate.trim() || null;
      if (editing) {
        return api.patch<Supplier>(`/procurement/suppliers/${editing.id}`, {
          version: editing.version,
          name: form.name.trim(),
          category: form.category.trim() || null,
          registrationNo: form.registrationNo.trim() || null,
          taxId: form.taxId.trim() || null,
          email: form.email.trim() || null,
          phone: form.phone.trim() || null,
          address: form.address.trim() || null,
          paymentTermDays: Math.trunc(termDays),
          currency,
          openingBalance,
          openingBalanceDate,
          status: form.status,
        });
      }
      return api.post<Supplier>('/procurement/suppliers', {
        name: form.name.trim(),
        category: form.category.trim() || undefined,
        registrationNo: form.registrationNo.trim() || undefined,
        taxId: form.taxId.trim() || undefined,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        address: form.address.trim() || undefined,
        paymentTermDays: Math.trunc(termDays),
        currency,
        openingBalance,
        openingBalanceDate: openingBalanceDate ?? undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setFormOpen(false);
      setEditing(null);
      setFormError(null);
      invalidate();
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const deleteSupplier = useMutation({
    mutationFn: (id: string) => api.delete(`/procurement/suppliers/${id}`),
    onSuccess: (res) => {
      toast.success(res.message);
      setDeleteTarget(null);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const addContact = useMutation({
    mutationFn: async () => {
      if (!contactsTargetId) throw new Error('No supplier selected');
      return api.post<SupplierContact>(`/procurement/suppliers/${contactsTargetId}/contacts`, {
        name: contactForm.name.trim(),
        role: contactForm.role.trim() || undefined,
        email: contactForm.email.trim() || undefined,
        phone: contactForm.phone.trim() || undefined,
        isPrimary: contactForm.isPrimary,
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setContactForm(EMPTY_CONTACT);
      setContactError(null);
      invalidate();
    },
    onError: (err) => setContactError(errorMessage(err)),
  });

  const setPrimaryContact = useMutation({
    mutationFn: ({ supplierId, contactId }: { supplierId: string; contactId: string }) =>
      api.patch<SupplierContact>(`/procurement/suppliers/${supplierId}/contacts/${contactId}`, { isPrimary: true }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const deleteContact = useMutation({
    mutationFn: ({ supplierId, contactId }: { supplierId: string; contactId: string }) =>
      api.delete(`/procurement/suppliers/${supplierId}/contacts/${contactId}`),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_SUPPLIER);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setForm({
      name: s.name,
      category: s.category ?? '',
      registrationNo: s.registrationNo ?? '',
      taxId: s.taxId ?? '',
      email: s.email ?? '',
      phone: s.phone ?? '',
      address: s.address ?? '',
      paymentTermDays: String(s.paymentTermDays),
      currency: s.currency,
      openingBalance: toMoneyInput(s.openingBalance),
      openingBalanceDate: s.openingBalanceDate ?? '',
      status: s.status,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const columns: Column<Supplier>[] = [
    { key: 'no', header: 'Supplier #', sortKey: 'supplierNo', cell: (s) => <span className="font-mono text-xs">{s.supplierNo}</span> },
    {
      key: 'name',
      header: 'Name',
      sortKey: 'name',
      cell: (s) => (
        <div>
          <p className="font-medium">{s.name}</p>
          {s.email ? <p className="text-xs text-muted-foreground">{s.email}</p> : null}
        </div>
      ),
    },
    { key: 'category', header: 'Category', sortKey: 'category', cell: (s) => s.category ?? '-' },
    { key: 'currency', header: 'Currency', cell: (s) => <span className="font-mono text-xs">{s.currency}</span> },
    { key: 'terms', header: 'Payment terms', cell: (s) => `${s.paymentTermDays} days` },
    {
      key: 'openingBalance',
      header: 'Opening balance',
      sortKey: 'openingBalance',
      className: 'text-right',
      cell: (s) => (
        <div className="text-right font-mono text-xs tabular-nums">
          <p>
            {s.currency} {formatMoney(s.openingBalance)}
          </p>
          {s.openingBalanceDate ? <p className="text-[11px] text-muted-foreground">{formatDate(s.openingBalanceDate)}</p> : null}
        </div>
      ),
    },
    {
      key: 'contacts',
      header: 'Contacts',
      cell: (s) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setContactsTargetId(s.id);
            setContactForm(EMPTY_CONTACT);
            setContactError(null);
          }}
        >
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          {s.contacts.length}
        </Button>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (s) => <StatusBadge status={s.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (s) =>
        canManage ? (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" aria-label={`Edit ${s.name}`} onClick={() => openEdit(s)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" aria-label={`Delete ${s.name}`} onClick={() => setDeleteTarget(s)}>
              <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <SearchBox
              value={q}
              onChange={(v) => {
                setQ(v);
                setQuery((cur) => ({ ...cur, page: 1 }));
              }}
              label="Search suppliers"
              placeholder="Search code, name, email, tax ID"
            />
            <Select
              aria-label="Filter suppliers by status"
              className="sm:w-36"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setQuery((cur) => ({ ...cur, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {SUPPLIER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {humanize(st)}
                </option>
              ))}
            </Select>
          </div>
          {canManage ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" /> New supplier
            </Button>
          ) : null}
        </div>
        <DataTable
          caption="Suppliers"
          columns={columns}
          rows={list.data?.data}
          meta={list.data?.meta}
          query={query}
          onQueryChange={(p) => setQuery((cur) => ({ ...cur, ...p }))}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => void list.refetch()}
          rowKey={(s) => s.id}
          emptyTitle="No suppliers found"
          emptyDescription="Create your first supplier to start issuing RFQs and purchase orders."
        />
      </Card>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent
          title={editing ? `Edit ${editing.supplierNo}` : 'New supplier'}
          description="Maintain vendor master details, payment terms, and billing currency."
          className="max-w-xl"
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveSupplier.mutate();
            }}
          >
            <FormError message={formError} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="sup-name" required>
                <Input id="sup-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Field>
              <Field label="Category" htmlFor="sup-cat">
                <Input id="sup-cat" placeholder="e.g. Raw Materials" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
              </Field>
              <Field label="Currency (ISO 3)" htmlFor="sup-currency" required>
                <Input id="sup-currency" required maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="Payment terms (days)" htmlFor="sup-terms">
                <Input id="sup-terms" type="number" min={0} max={365} value={form.paymentTermDays} onChange={(e) => setForm({ ...form, paymentTermDays: e.target.value })} />
              </Field>
              <Field label="Opening balance" htmlFor="sup-opening" hint="Positive for payable owed to supplier, negative for advance/credit.">
                <Input
                  id="sup-opening"
                  inputMode="decimal"
                  className="font-mono"
                  placeholder="0.00"
                  value={form.openingBalance}
                  onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
                />
              </Field>
              <Field label="Opening balance date" htmlFor="sup-opening-date">
                <Input
                  id="sup-opening-date"
                  type="date"
                  value={form.openingBalanceDate}
                  onChange={(e) => setForm({ ...form, openingBalanceDate: e.target.value })}
                />
              </Field>
              <Field label="Email" htmlFor="sup-email">
                <Input id="sup-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </Field>
              <Field label="Phone" htmlFor="sup-phone">
                <Input id="sup-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </Field>
              <Field label="Registration No." htmlFor="sup-reg">
                <Input id="sup-reg" value={form.registrationNo} onChange={(e) => setForm({ ...form, registrationNo: e.target.value })} />
              </Field>
              <Field label="Tax ID" htmlFor="sup-tax">
                <Input id="sup-tax" value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} />
              </Field>
            </div>
            {editing ? (
              <Field label="Status" htmlFor="sup-status">
                <Select id="sup-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as SupplierStatus })}>
                  {SUPPLIER_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {humanize(st)}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label="Address" htmlFor="sup-address">
              <Textarea id="sup-address" rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saveSupplier.isPending}>
                {editing ? 'Save changes' : 'Create supplier'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!contactsTargetId} onOpenChange={(open) => !open && setContactsTargetId(null)}>
        <DialogContent
          title={contactsSupplier ? `Contacts — ${contactsSupplier.name}` : 'Supplier contacts'}
          description="Manage account representatives and designate the primary contact."
          className="max-w-xl"
        >
          {contactsSupplier ? (
            <div className="space-y-4">
              {contactsSupplier.contacts.length === 0 ? (
                <p className="text-sm text-muted-foreground">No contacts recorded yet.</p>
              ) : (
                <div className="divide-y divide-border rounded-md border border-border">
                  {contactsSupplier.contacts.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{c.name}</span>
                          {c.isPrimary ? <Badge tone="info">Primary</Badge> : null}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {[c.role, c.email, c.phone].filter(Boolean).join(' · ') || 'No contact details'}
                        </p>
                      </div>
                      {canManage ? (
                        <div className="flex items-center gap-1">
                          {!c.isPrimary ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Set primary"
                              loading={setPrimaryContact.isPending}
                              onClick={() => setPrimaryContact.mutate({ supplierId: contactsSupplier.id, contactId: c.id })}
                            >
                              <Star className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Remove ${c.name}`}
                            loading={deleteContact.isPending}
                            onClick={() => deleteContact.mutate({ supplierId: contactsSupplier.id, contactId: c.id })}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {canManage ? (
                <form
                  className="space-y-3 rounded-md border border-border bg-muted/30 p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    addContact.mutate();
                  }}
                >
                  <p className="text-sm font-medium">Add contact</p>
                  <FormError message={contactError} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Name" htmlFor="ct-name" required>
                      <Input id="ct-name" required value={contactForm.name} onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })} />
                    </Field>
                    <Field label="Role" htmlFor="ct-role">
                      <Input id="ct-role" placeholder="Account Manager" value={contactForm.role} onChange={(e) => setContactForm({ ...contactForm, role: e.target.value })} />
                    </Field>
                    <Field label="Email" htmlFor="ct-email">
                      <Input id="ct-email" type="email" value={contactForm.email} onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })} />
                    </Field>
                    <Field label="Phone" htmlFor="ct-phone">
                      <Input id="ct-phone" value={contactForm.phone} onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })} />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={contactForm.isPrimary} onChange={(e) => setContactForm({ ...contactForm, isPrimary: e.target.checked })} />
                    Set as primary contact
                  </label>
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" loading={addContact.isPending}>
                      Add contact
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete supplier"
        description={deleteTarget ? `Soft-delete supplier ${deleteTarget.supplierNo} (${deleteTarget.name})? Suppliers with open POs cannot be deleted.` : undefined}
        confirmLabel="Delete"
        destructive
        loading={deleteSupplier.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteSupplier.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
