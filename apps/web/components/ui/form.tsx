'use client';

import * as React from 'react';
import type { FieldError, FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Label } from './input';

/** Label + control + error, with the ids wired for assistive technology. */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: FieldError | string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const message = typeof error === 'string' ? error : error?.message;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {required ? <span aria-hidden="true" className="text-destructive"> *</span> : null}
      </Label>
      {children}
      {hint && !message ? (
        <p id={`${htmlFor}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {message ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs text-destructive">
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** `aria` props for a control inside Field. */
export function fieldAria(id: string, error?: FieldError | string, hint?: string) {
  const has = typeof error === 'string' ? error.length > 0 : !!error;
  return { id, 'aria-invalid': has || undefined, 'aria-describedby': has ? `${id}-error` : hint ? `${id}-hint` : undefined } as const;
}

/**
 * Copies server validation details (`details[].field`) into react-hook-form. Unknown fields and non-validation
 * errors are returned so the caller can show them in a banner or toast. Returns the unmapped message, if any.
 */
export function applyServerErrors<T extends FieldValues>(e: unknown, setError: UseFormSetError<T>, known: readonly string[]): string | null {
  if (!(e instanceof ApiError)) return e instanceof Error ? e.message : 'Something went wrong';
  const fields = e.fieldErrors();
  let mapped = 0;
  for (const [field, message] of Object.entries(fields)) {
    const root = field.split('.')[0] ?? field;
    if (known.includes(field) || known.includes(root)) {
      setError(field as Path<T>, { type: 'server', message });
      mapped++;
    }
  }
  if (mapped > 0 && mapped === Object.keys(fields).length) return null;
  return e.displayMessage;
}

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {message}
    </p>
  );
}
