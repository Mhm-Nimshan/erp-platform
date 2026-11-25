'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Eye, Plus, RotateCcw, Star, Trash2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { SearchBox } from '@/components/data/search-box';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, Skeleton, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, listOf, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal } from '@/lib/utils';
import type { CrmCodeName, CrmCustomerBrief, CrmCustomerDetail, CustomerType } from './types';

function CreateCustomerDialog({
  open,
  onOpenChange,
  categories,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  categories: CrmCodeName[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [type, setType] = React.useState<CustomerType>('business');
  const [name, setName] = React.useState('');
  const [legalName, setLegalName] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [website, setWebsite] = React.useState('');
  const [registrationNo, setRegistrationNo] = React.useState('');
  const [taxId, setTaxId] = React.useState('');
  const [creditLimit, setCreditLimit] = React.useState('0.00');
  const [paymentTermsDays, setPaymentTermsDays] = React.useState('30');
  const [currency, setCurrency] = React.useState('LKR');
  const [notes, setNotes] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Customer name is required.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/crm/customers', {
        type,
        name: name.trim(),
        ...(legalName.trim() ? { legalName: legalName.trim() } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(website.trim() ? { website: website.trim() } : {}),
        ...(registrationNo.trim() ? { registrationNo: registrationNo.trim() } : {}),
        ...(taxId.trim() ? { taxId: taxId.trim() } : {}),
        ...(creditLimit.trim() ? { creditLimit: creditLimit.trim() } : {}),
        ...(paymentTermsDays.trim() ? { paymentTermsDays: Number(paymentTermsDays) } : {}),
        ...(currency.trim() ? { currency: currency.trim().toUpperCase() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      toast.success('Customer created');
      await qc.invalidateQueries({ queryKey: ['crm'] });
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New customer" description="Register an individual or business customer account." className="max-w-xl">
        <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type" htmlFor="cust-type" required>
              <Select id="cust-type" value={type} onChange={(e) => setType(e.target.value as CustomerType)}>
                <option value="business">Business</option>
                <option value="individual">Individual</option>
              </Select>
            </Field>
            <Field label="Category" htmlFor="cust-cat">
              <Select id="cust-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" htmlFor="cust-name" required>
              <Input id="cust-name" value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="Legal name" htmlFor="cust-legal">
              <Input id="cust-legal" value={legalName} onChange={(e) => setLegalName(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Email" htmlFor="cust-email">
              <Input id="cust-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Phone" htmlFor="cust-phone">
              <Input id="cust-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Registration no" htmlFor="cust-reg">
              <Input id="cust-reg" value={registrationNo} onChange={(e) => setRegistrationNo(e.target.value)} />
            </Field>
            <Field label="Tax ID" htmlFor="cust-tax">
              <Input id="cust-tax" value={taxId} onChange={(e) => setTaxId(e.target.value)} />
            </Field>
            <Field label="Website" htmlFor="cust-web">
              <Input id="cust-web" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Credit limit" htmlFor="cust-cl">
              <Input id="cust-cl" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} />
            </Field>
            <Field label="Payment terms (days)" htmlFor="cust-pt">
              <Input id="cust-pt" type="number" min={0} max={3650} value={paymentTermsDays} onChange={(e) => setPaymentTermsDays(e.target.value)} />
            </Field>
            <Field label="Currency" htmlFor="cust-cur">
              <Input id="cust-cur" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
            </Field>
          </div>
          <Field label="Notes" htmlFor="cust-notes">
            <Textarea id="cust-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Create customer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CustomerDetailDialog({
  customerId,
  open,
  onOpenChange,
  canUpdate,
}: {
  customerId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  canUpdate: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();

  const detail = useQuery({
    queryKey: ['crm', 'customers', 'detail', customerId],
    queryFn: async () => (await api.get<CrmCustomerDetail>(`/crm/customers/${customerId}`)).data,
  });

  // Add contact state
  const [cName, setCName] = React.useState('');
  const [cTitle, setCTitle] = React.useState('');
  const [cEmail, setCEmail] = React.useState('');
  const [cPhone, setCPhone] = React.useState('');
  const [cPrimary, setCPrimary] = React.useState(false);
  const [savingContact, setSavingContact] = React.useState(false);

  // Save address state
  const [aType, setAType] = React.useState<'billing' | 'shipping'>('billing');
  const [aLine1, setALine1] = React.useState('');
  const [aLine2, setALine2] = React.useState('');
  const [aCity, setACity] = React.useState('');
  const [aDistrict, setADistrict] = React.useState('');
  const [aPostal, setAPostal] = React.useState('');
  const [aCountry, setACountry] = React.useState('LK');
  const [savingAddress, setSavingAddress] = React.useState(false);

  const c = detail.data;
  const editable = canUpdate && c && c.status !== 'archived';

  const handleStatusChange = async (nextStatus: 'active' | 'inactive' | 'blocked') => {
    if (!c) return;
    try {
      await api.post(`/crm/customers/${c.id}/status`, { version: c.version, status: nextStatus });
      toast.success(`Customer marked ${nextStatus}`);
      await qc.invalidateQueries({ queryKey: ['crm'] });
    } catch (err) {
      toast.error(err);
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!c || !cName.trim()) return;
    setSavingContact(true);
    try {
      await api.post(`/crm/customers/${c.id}/contacts`, {
        name: cName.trim(),
        ...(cTitle.trim() ? { jobTitle: cTitle.trim() } : {}),
        ...(cEmail.trim() ? { email: cEmail.trim() } : {}),
        ...(cPhone.trim() ? { phone: cPhone.trim() } : {}),
        isPrimary: cPrimary,
      });
      toast.success('Contact added');
      setCName('');
      setCTitle('');
      setCEmail('');
      setCPhone('');
      setCPrimary(false);
      await qc.invalidateQueries({ queryKey: ['crm', 'customers', 'detail', customerId] });
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingContact(false);
    }
  };

  const handleSetPrimary = async (contactId: string) => {
    if (!c) return;
    try {
      await api.post(`/crm/customers/${c.id}/contacts/${contactId}/primary`, {});
      toast.success('Primary contact updated');
      await qc.invalidateQueries({ queryKey: ['crm', 'customers', 'detail', customerId] });
    } catch (err) {
      toast.error(err);
    }
  };

  const handleRemoveContact = async (contactId: string) => {
    if (!c) return;
    try {
      await api.delete(`/crm/customers/${c.id}/contacts/${contactId}`);
      toast.success('Contact removed');
      await qc.invalidateQueries({ queryKey: ['crm', 'customers', 'detail', customerId] });
    } catch (err) {
      toast.error(err);
    }
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!c || !aLine1.trim() || !aCity.trim()) return;
    setSavingAddress(true);
    try {
      await api.put(`/crm/customers/${c.id}/addresses`, {
        type: aType,
        line1: aLine1.trim(),
        ...(aLine2.trim() ? { line2: aLine2.trim() } : {}),
        city: aCity.trim(),
        ...(aDistrict.trim() ? { district: aDistrict.trim() } : {}),
        ...(aPostal.trim() ? { postalCode: aPostal.trim() } : {}),
        ...(aCountry.trim() ? { country: aCountry.trim().toUpperCase() } : {}),
      });
      toast.success(`${aType === 'billing' ? 'Billing' : 'Shipping'} address saved`);
      setALine1('');
      setALine2('');
      setACity('');
      setADistrict('');
      setAPostal('');
      await qc.invalidateQueries({ queryKey: ['crm', 'customers', 'detail', customerId] });
    } catch (err) {
      toast.error(err);
    } finally {
      setSavingAddress(false);
    }
  };

  const handleRemoveAddress = async (type: 'billing' | 'shipping') => {
    if (!c) return;
    try {
      await api.delete(`/crm/customers/${c.id}/addresses/${type}`);
      toast.success('Address removed');
      await qc.invalidateQueries({ queryKey: ['crm', 'customers', 'detail', customerId] });
    } catch (err) {
      toast.error(err);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={c ? `${c.customerCode} — ${c.name}` : 'Customer details'}
        description={c ? `${c.type} customer · created ${formatDate(c.createdAt)}` : undefined}
        className="max-w-2xl"
      >
        {detail.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : c ? (
          <div className="space-y-5 text-sm">
            <div className="grid gap-2 rounded-md border border-border bg-muted/30 p-3 sm:grid-cols-2">
              <div>
                <p className="text-xs text-muted-foreground">Status</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <StatusBadge status={c.status} />
                  {editable ? (
                    <Select
                      aria-label="Change customer status"
                      className="h-7 w-32 text-xs"
                      value={c.status}
                      onChange={(e) => void handleStatusChange(e.target.value as 'active' | 'inactive' | 'blocked')}
                    >
                      <option value="active">active</option>
                      <option value="inactive">inactive</option>
                      <option value="blocked">blocked</option>
                    </Select>
                  ) : null}
                </div>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Credit & Terms</p>
                <p className="mt-1 font-mono text-xs">
                  Limit {formatDecimal(c.creditLimit)} {c.currency ?? ''} · Net {c.paymentTermsDays}d
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Contact</p>
                <p className="mt-0.5 text-xs">{c.email ?? '-'} · {c.phone ?? '-'}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Registration / Tax</p>
                <p className="mt-0.5 text-xs">
                  {c.registrationNo ?? '-'} / {c.taxId ?? '-'}
                </p>
              </div>
              {c.notes ? (
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground">Notes</p>
                  <p className="mt-0.5 text-xs">{c.notes}</p>
                </div>
              ) : null}
            </div>

            {/* Contacts */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Contacts ({c.contacts.length})</h3>
              {c.contacts.length === 0 ? (
                <p className="text-xs text-muted-foreground">No contacts recorded.</p>
              ) : (
                <div className="divide-y divide-border rounded-md border border-border">
                  {c.contacts.map((k) => (
                    <div key={k.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <div>
                        <p className="font-medium">
                          {k.name}{' '}
                          {k.isPrimary ? <Badge tone="info" className="ml-1">Primary</Badge> : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {[k.jobTitle, k.email, k.phone].filter(Boolean).join(' · ') || '-'}
                        </p>
                      </div>
                      {editable ? (
                        <div className="flex items-center gap-1">
                          {!k.isPrimary ? (
                            <Button size="sm" variant="ghost" onClick={() => void handleSetPrimary(k.id)} title="Make primary">
                              <Star className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                          <Button size="sm" variant="ghost" onClick={() => void handleRemoveContact(k.id)} title="Remove contact">
                            <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {editable ? (
                <form onSubmit={(e) => void handleAddContact(e)} className="grid gap-2 rounded-md border border-border p-3">
                  <p className="text-xs font-medium text-muted-foreground">Add contact</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input placeholder="Contact name *" value={cName} onChange={(e) => setCName(e.target.value)} required />
                    <Input placeholder="Job title" value={cTitle} onChange={(e) => setCTitle(e.target.value)} />
                    <Input type="email" placeholder="Email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} />
                    <Input placeholder="Phone" value={cPhone} onChange={(e) => setCPhone(e.target.value)} />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-xs">
                      <Checkbox checked={cPrimary} onChange={(e) => setCPrimary(e.target.checked)} />
                      Set as primary contact
                    </label>
                    <Button type="submit" size="sm" loading={savingContact}>
                      Add contact
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>

            {/* Addresses */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Addresses ({c.addresses.length})</h3>
              {c.addresses.length === 0 ? (
                <p className="text-xs text-muted-foreground">No billing or shipping addresses saved.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {c.addresses.map((a) => (
                    <div key={a.type} className="flex items-start justify-between rounded-md border border-border p-3">
                      <div className="text-xs">
                        <Badge tone="neutral" className="mb-1 uppercase">{a.type}</Badge>
                        <p className="font-medium">{a.line1}</p>
                        {a.line2 ? <p>{a.line2}</p> : null}
                        <p className="text-muted-foreground">
                          {[a.city, a.district, a.postalCode, a.country].filter(Boolean).join(', ')}
                        </p>
                      </div>
                      {editable ? (
                        <Button size="sm" variant="ghost" onClick={() => void handleRemoveAddress(a.type)} title="Remove address">
                          <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {editable ? (
                <form onSubmit={(e) => void handleSaveAddress(e)} className="grid gap-2 rounded-md border border-border p-3">
                  <p className="text-xs font-medium text-muted-foreground">Save / update address</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Select value={aType} onChange={(e) => setAType(e.target.value as 'billing' | 'shipping')}>
                      <option value="billing">Billing</option>
                      <option value="shipping">Shipping</option>
                    </Select>
                    <Input placeholder="Address line 1 *" value={aLine1} onChange={(e) => setALine1(e.target.value)} required className="sm:col-span-2" />
                    <Input placeholder="Address line 2" value={aLine2} onChange={(e) => setALine2(e.target.value)} />
                    <Input placeholder="City *" value={aCity} onChange={(e) => setACity(e.target.value)} required />
                    <Input placeholder="District" value={aDistrict} onChange={(e) => setADistrict(e.target.value)} />
                    <Input placeholder="Postal code" value={aPostal} onChange={(e) => setAPostal(e.target.value)} />
                    <Input placeholder="Country (2-letter)" maxLength={2} value={aCountry} onChange={(e) => setACountry(e.target.value.toUpperCase())} />
                    <div className="flex justify-end">
                      <Button type="submit" size="sm" loading={savingAddress}>
                        Save address
                      </Button>
                    </div>
                  </div>
                </form>
              ) : null}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function CustomersTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canView = can('crm.customers.view');
  const canCreate = can('crm.customers.create');
  const canUpdate = can('crm.customers.update');
  const canArchive = can('crm.customers.archive');

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: 'customerCode' });
  const [q, setQ] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState('');
  const [includeArchived, setIncludeArchived] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [viewId, setViewId] = React.useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = React.useState<{ row: CrmCustomerBrief; mode: 'archive' | 'restore' } | null>(null);
  const [archiving, setArchiving] = React.useState(false);

  const categories = useQuery({
    queryKey: ['crm', 'customer-categories', 'lookup'],
    enabled: canView,
    queryFn: async () => (await listOf<CrmCodeName>('/crm/customer-categories', { pageSize: 100 })).items,
  });

  const customers = useQuery({
    queryKey: ['crm', 'customers', query, q, statusFilter, typeFilter, includeArchived],
    enabled: canView,
    queryFn: () =>
      apiRequest<CrmCustomerBrief[], PageMeta>('/crm/customers', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          q: q || undefined,
          status: statusFilter || undefined,
          type: typeFilter || undefined,
          includeArchived: includeArchived ? 'true' : undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const handleArchiveConfirm = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    try {
      const endpoint = archiveTarget.mode === 'archive' ? 'archive' : 'restore';
      await api.post(`/crm/customers/${archiveTarget.row.id}/${endpoint}`, { version: archiveTarget.row.version });
      toast.success(`Customer ${archiveTarget.mode === 'archive' ? 'archived' : 'restored'}`);
      await qc.invalidateQueries({ queryKey: ['crm'] });
      setArchiveTarget(null);
    } catch (err) {
      toast.error(err);
    } finally {
      setArchiving(false);
    }
  };

  const columns: Column<CrmCustomerBrief>[] = [
    { key: 'code', header: 'Code', sortKey: 'customerCode', cell: (c) => <span className="font-mono text-xs">{c.customerCode}</span> },
    {
      key: 'name',
      header: 'Customer',
      sortKey: 'name',
      cell: (c) => (
        <div>
          <p className="font-medium">{c.name}</p>
          {c.legalName ? <p className="text-xs text-muted-foreground">{c.legalName}</p> : null}
        </div>
      ),
    },
    { key: 'type', header: 'Type', cell: (c) => <Badge tone="neutral">{c.type}</Badge> },
    { key: 'category', header: 'Category', cell: (c) => c.category?.name ?? '-' },
    {
      key: 'contact',
      header: 'Contact',
      cell: (c) => (
        <div className="text-xs">
          <p>{c.email ?? '-'}</p>
          <p className="text-muted-foreground">{c.phone ?? ''}</p>
        </div>
      ),
    },
    {
      key: 'credit',
      header: 'Credit / Terms',
      className: 'text-right',
      cell: (c) => (
        <div className="font-mono text-xs">
          <p>{formatDecimal(c.creditLimit)}</p>
          <p className="text-muted-foreground">Net {c.paymentTermsDays}d</p>
        </div>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (c) => <StatusBadge status={c.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (c) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => setViewId(c.id)}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Details
          </Button>
          {canArchive && c.status !== 'archived' ? (
            <Button size="sm" variant="ghost" onClick={() => setArchiveTarget({ row: c, mode: 'archive' })} title="Archive customer">
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          ) : null}
          {canArchive && c.status === 'archived' ? (
            <Button size="sm" variant="secondary" onClick={() => setArchiveTarget({ row: c, mode: 'restore' })}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Restore
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  if (!canView) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">You do not have permission to view customers.</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <SearchBox
              value={q}
              onChange={(v) => {
                setQ(v);
                setQuery((prev) => ({ ...prev, page: 1 }));
              }}
              placeholder="Search customers by name, code, email..."
              label="Search customers"
            />
            <Select
              aria-label="Filter by status"
              className="sm:w-36"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setQuery((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <option value="">All active</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="blocked">Blocked</option>
              <option value="archived">Archived</option>
            </Select>
            <Select
              aria-label="Filter by type"
              className="sm:w-36"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setQuery((prev) => ({ ...prev, page: 1 }));
              }}
            >
              <option value="">All types</option>
              <option value="business">Business</option>
              <option value="individual">Individual</option>
            </Select>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Checkbox
                checked={includeArchived}
                onChange={(e) => {
                  setIncludeArchived(e.target.checked);
                  setQuery((prev) => ({ ...prev, page: 1 }));
                }}
              />
              Include archived
            </label>
          </div>
          {canCreate ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New customer
            </Button>
          ) : null}
        </div>

        <DataTable
          caption="CRM Customers"
          columns={columns}
          rows={customers.data?.data}
          meta={customers.data?.meta}
          query={query}
          onQueryChange={(patch) => setQuery((prev) => ({ ...prev, ...patch }))}
          loading={customers.isFetching}
          error={customers.error}
          onRetry={() => void customers.refetch()}
          rowKey={(c) => c.id}
          emptyTitle="No customers found"
          emptyDescription="Create a customer or convert a qualified lead."
        />
      </Card>

      {createOpen ? <CreateCustomerDialog open onOpenChange={setCreateOpen} categories={categories.data ?? []} /> : null}
      {viewId ? (
        <CustomerDetailDialog
          key={viewId}
          customerId={viewId}
          open
          onOpenChange={(o) => !o && setViewId(null)}
          canUpdate={canUpdate}
        />
      ) : null}
      {archiveTarget ? (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setArchiveTarget(null)}
          title={archiveTarget.mode === 'archive' ? `Archive ${archiveTarget.row.name}?` : `Restore ${archiveTarget.row.name}?`}
          description={
            archiveTarget.mode === 'archive'
              ? 'Archived customers are hidden from new sales and tickets. Customers with open opportunities or tickets cannot be archived.'
              : 'Restoring returns this customer to active status.'
          }
          confirmLabel={archiveTarget.mode === 'archive' ? 'Archive customer' : 'Restore customer'}
          destructive={archiveTarget.mode === 'archive'}
          loading={archiving}
          onConfirm={handleArchiveConfirm}
        />
      ) : null}
    </div>
  );
}
