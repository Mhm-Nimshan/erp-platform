'use client';

import { AlertCircle } from 'lucide-react';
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
        {required ? (
          <span aria-hidden="true" className="text-destructive">
            {' '}
            *
          </span>
        ) : null}
      </Label>
      {children}
      {hint && !message ? (
        <p id={`${htmlFor}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {message ? (
        <p id={`${htmlFor}-error`} role="alert" className="flex items-center gap-1 text-xs font-medium text-destructive">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Structured section grouping for multi-part enterprise forms. */
export function FormSection({
  title,
  description,
  className,
  children,
}: {
  title: string;
  description?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className={cn('space-y-3 rounded-lg border border-border/80 bg-muted/15 p-4', className)}>
      <div className="border-b border-border/60 pb-2">
        <legend className="text-sm font-semibold text-foreground">{title}</legend>
        {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </fieldset>
  );
}

/** `aria` props for a control inside Field. */
export function fieldAria(id: string, error?: FieldError | string, hint?: string) {
  const has = typeof error === 'string' ? error.length > 0 : !!error;
  return {
    id,
    'aria-invalid': has || undefined,
    'aria-describedby': has ? `${id}-error` : hint ? `${id}-hint` : undefined,
  } as const;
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
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
