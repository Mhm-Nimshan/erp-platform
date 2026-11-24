'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import type { Address, EmergencyContact } from '@/lib/types';
import { humanize } from '@/lib/utils';

const addressSchema = z.object({
  type: z.enum(['permanent', 'current']),
  line1: z.string().trim().min(1, 'Address line 1 is required').max(200),
  line2: z.string().max(200),
  city: z.string().trim().min(1, 'City is required').max(100),
  district: z.string().max(100),
  postalCode: z.string().max(20),
  country: z.string().refine((v) => v === '' || /^[A-Z]{2}$/.test(v), 'Use a 2-letter code such as LK'),
});
type AddressValues = z.infer<typeof addressSchema>;

const contactSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  relationship: z.string().trim().min(2, 'Relationship is required').max(60),
  phone: z.string().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number'),
  email: z.string().refine((v) => v === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Enter a valid email address'),
});
type ContactValues = z.infer<typeof contactSchema>;

const compact = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== ''));

export function AddressDialog({ open, onOpenChange, type, current, endpoint, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; type: 'permanent' | 'current'; current?: Address; endpoint: string; onSaved: () => void;
}) {
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, reset, setError: setFieldError, formState: { errors, isSubmitting } } = useForm<AddressValues>({
    resolver: zodResolver(addressSchema),
    defaultValues: { type, line1: '', line2: '', city: '', district: '', postalCode: '', country: 'LK' },
  });
  React.useEffect(() => {
    if (open) reset({ type, line1: current?.line1 ?? '', line2: current?.line2 ?? '', city: current?.city ?? '', district: current?.district ?? '', postalCode: current?.postalCode ?? '', country: current?.country ?? 'LK' });
    setError(null);
  }, [open, type, current, reset]);
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.put(endpoint, compact(v));
      toast.success('Address saved');
      onOpenChange(false);
      onSaved();
    } catch (e) {
      setError(applyServerErrors(e, setFieldError, Object.keys(v)));
    }
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`${humanize(type)} address`}>
        <form onSubmit={submit} noValidate className="grid gap-3">
          <Field label="Address line 1" htmlFor="addr-line1" error={errors.line1} required><Input {...fieldAria('addr-line1', errors.line1)} {...register('line1')} /></Field>
          <Field label="Address line 2" htmlFor="addr-line2" error={errors.line2}><Input {...fieldAria('addr-line2', errors.line2)} {...register('line2')} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="City" htmlFor="addr-city" error={errors.city} required><Input {...fieldAria('addr-city', errors.city)} {...register('city')} /></Field>
            <Field label="District" htmlFor="addr-district" error={errors.district}><Input {...fieldAria('addr-district', errors.district)} {...register('district')} /></Field>
            <Field label="Postal code" htmlFor="addr-postal" error={errors.postalCode}><Input {...fieldAria('addr-postal', errors.postalCode)} {...register('postalCode')} /></Field>
            <Field label="Country (ISO code)" htmlFor="addr-country" error={errors.country}><Input maxLength={2} {...fieldAria('addr-country', errors.country)} {...register('country')} /></Field>
          </div>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Save address</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ContactDialog({ open, onOpenChange, endpoint, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; endpoint: string; onSaved: () => void }) {
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, reset, setError: setFieldError, formState: { errors, isSubmitting } } = useForm<ContactValues>({
    resolver: zodResolver(contactSchema),
    defaultValues: { name: '', relationship: '', phone: '', email: '' },
  });
  React.useEffect(() => {
    if (open) reset({ name: '', relationship: '', phone: '', email: '' });
    setError(null);
  }, [open, reset]);
  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post(endpoint, compact(v));
      toast.success('Emergency contact added');
      onOpenChange(false);
      onSaved();
    } catch (e) {
      setError(applyServerErrors(e, setFieldError, Object.keys(v)));
    }
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add emergency contact">
        <form onSubmit={submit} noValidate className="grid gap-3">
          <Field label="Name" htmlFor="ec-name" error={errors.name} required><Input {...fieldAria('ec-name', errors.name)} {...register('name')} /></Field>
          <Field label="Relationship" htmlFor="ec-rel" error={errors.relationship} required><Input {...fieldAria('ec-rel', errors.relationship)} {...register('relationship')} /></Field>
          <Field label="Phone" htmlFor="ec-phone" error={errors.phone} required><Input type="tel" {...fieldAria('ec-phone', errors.phone)} {...register('phone')} /></Field>
          <Field label="Email" htmlFor="ec-email" error={errors.email}><Input type="email" {...fieldAria('ec-email', errors.email)} {...register('email')} /></Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Add contact</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Addresses and emergency contacts. `base` is `/employees/:id` for staff and `/me/employee` for self-service; the
 * self-service API has no address delete, so `canRemoveAddress` is false there.
 */
export function AddressesAndContacts({ base, addresses, contacts, canEdit, canRemoveAddress, onChanged }: {
  base: string; addresses: Address[]; contacts: EmergencyContact[]; canEdit: boolean; canRemoveAddress: boolean; onChanged: () => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = React.useState<'permanent' | 'current' | null>(null);
  const [addingContact, setAddingContact] = React.useState(false);
  const [removeContact, setRemoveContact] = React.useState<EmergencyContact | null>(null);
  const [removeAddress, setRemoveAddress] = React.useState<Address | null>(null);
  const [busy, setBusy] = React.useState(false);

  const run = async (fn: () => Promise<unknown>, done: string, close: () => void) => {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      close();
      onChanged();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {(['permanent', 'current'] as const).map((type) => {
        const a = addresses.find((x) => x.type === type);
        return (
          <Card key={type}>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>{humanize(type)} address</CardTitle>
              {canEdit ? (
                <div className="flex gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setEditing(type)} aria-label={`${a ? 'Edit' : 'Add'} ${type} address`}>
                    {a ? <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> : <Plus className="h-3.5 w-3.5" aria-hidden="true" />} {a ? 'Edit' : 'Add'}
                  </Button>
                  {a && canRemoveAddress ? (
                    <Button size="sm" variant="ghost" aria-label={`Remove ${type} address`} onClick={() => setRemoveAddress(a)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                  ) : null}
                </div>
              ) : null}
            </CardHeader>
            <CardContent className="text-sm">
              {a ? (
                <address className="not-italic leading-relaxed">
                  {a.line1}<br />{a.line2 ? <>{a.line2}<br /></> : null}{a.city}{a.district ? `, ${a.district}` : ''} {a.postalCode ?? ''}<br />{a.country ?? ''}
                </address>
              ) : <p className="text-muted-foreground">Not recorded.</p>}
            </CardContent>
          </Card>
        );
      })}
      <Card className="lg:col-span-2">
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Emergency contacts</CardTitle>
          {canEdit ? <Button size="sm" variant="secondary" onClick={() => setAddingContact(true)}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add contact</Button> : null}
        </CardHeader>
        <CardContent>
          {contacts.length === 0 ? <p className="text-sm text-muted-foreground">No emergency contacts recorded.</p> : (
            <ul className="divide-y divide-border text-sm">
              {contacts.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                  <span><span className="font-medium">{c.name}</span> <span className="text-muted-foreground">({c.relationship})</span><br /><span className="text-muted-foreground">{c.phone}{c.email ? ` | ${c.email}` : ''}</span></span>
                  {canEdit ? <Button size="sm" variant="ghost" aria-label={`Remove ${c.name}`} onClick={() => setRemoveContact(c)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button> : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AddressDialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} type={editing ?? 'permanent'} current={addresses.find((x) => x.type === editing)} endpoint={`${base}/addresses`} onSaved={onChanged} />
      <ContactDialog open={addingContact} onOpenChange={setAddingContact} endpoint={`${base}/emergency-contacts`} onSaved={onChanged} />
      <ConfirmDialog open={removeContact !== null} onOpenChange={(o) => !o && setRemoveContact(null)} title="Remove emergency contact" description={`Remove ${removeContact?.name ?? ''} from the emergency contacts?`} confirmLabel="Remove" destructive loading={busy}
        onConfirm={() => run(() => api.delete(`${base}/emergency-contacts/${removeContact!.id}`), 'Contact removed', () => setRemoveContact(null))} />
      <ConfirmDialog open={removeAddress !== null} onOpenChange={(o) => !o && setRemoveAddress(null)} title="Remove address" description={`Remove the ${removeAddress?.type ?? ''} address?`} confirmLabel="Remove" destructive loading={busy}
        onConfirm={() => run(() => api.delete(`${base}/addresses/${removeAddress!.type}`), 'Address removed', () => setRemoveAddress(null))} />
    </div>
  );
}
