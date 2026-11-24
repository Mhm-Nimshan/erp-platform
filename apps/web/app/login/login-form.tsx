'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { ApiError, api, apiRequest } from '@/lib/api';
import { ME_KEY } from '@/lib/session';
import type { Profile } from '@/lib/types';

const schema = z.object({
  email: z.string().min(1, 'Enter your email').email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});
type Values = z.infer<typeof schema>;

/** Only same-origin relative paths are honoured, so a crafted link cannot bounce the user to another site. */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\') || next.startsWith('/login')) return '/dashboard';
  return next;
}

export function LoginForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const next = safeNext(useSearchParams().get('next'));
  const [formError, setFormError] = React.useState<string | null>(null);
  const [profile, setProfile] = React.useState<Profile | null>(null);
  const [companyId, setCompanyId] = React.useState('');
  const [switching, setSwitching] = React.useState(false);

  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const finish = (p: Profile) => {
    qc.clear();
    qc.setQueryData(ME_KEY, p);
    router.replace(next);
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const r = await apiRequest<Profile>('/auth/login', { method: 'POST', body: values, noAuthRedirect: true });
      if (r.data.companies.length > 1) {
        setProfile(r.data);
        setCompanyId(r.data.activeCompanyId);
      } else finish(r.data);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setFormError('Email or password is incorrect.');
      else if (e instanceof ApiError && e.status === 429) setFormError('Too many attempts. Wait a minute and try again.');
      else setFormError(applyServerErrors(e, setError, ['email', 'password']));
    }
  });

  const chooseCompany = async () => {
    if (!profile) return;
    setFormError(null);
    if (companyId === profile.activeCompanyId) return finish(profile);
    setSwitching(true);
    try {
      finish((await api.post<Profile>('/auth/switch-company', { companyId })).data);
    } catch (e) {
      setFormError(e instanceof ApiError ? e.displayMessage : 'Could not switch company');
    } finally {
      setSwitching(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{profile ? 'Choose a company' : 'Sign in'}</CardTitle>
          <CardDescription>{profile ? `Signed in as ${profile.user.email}` : 'Use your ERP account to continue.'}</CardDescription>
        </CardHeader>
        <CardContent>
          {profile ? (
            <div className="flex flex-col gap-4">
              <Field label="Company" htmlFor="company">
                <Select id="company" value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
                  {profile.companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
              </Field>
              <FormError message={formError} />
              <Button loading={switching} onClick={() => void chooseCompany()}>Continue</Button>
            </div>
          ) : (
            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
              <Field label="Email" htmlFor="email" error={errors.email} required>
                <Input type="email" autoComplete="username" autoFocus {...fieldAria('email', errors.email)} {...register('email')} />
              </Field>
              <Field label="Password" htmlFor="password" error={errors.password} required>
                <Input type="password" autoComplete="current-password" {...fieldAria('password', errors.password)} {...register('password')} />
              </Field>
              <FormError message={formError} />
              <Button type="submit" loading={isSubmitting}>Sign in</Button>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
