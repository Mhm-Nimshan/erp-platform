import * as React from 'react';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-lg border border-border bg-card text-foreground shadow-sm', className)} {...props} />;
}
export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1 border-b border-border px-4 py-3 sm:px-5', className)} {...props} />;
}
export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-base font-semibold', className)} {...props} />;
}
export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />;
}
export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-4 py-4 sm:px-5', className)} {...props} />;
}

const tones = {
  neutral: 'bg-muted text-foreground',
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-destructive/15 text-destructive',
  info: 'bg-accent text-accent-foreground',
} as const;
export type BadgeTone = keyof typeof tones;

export function Badge({ tone = 'neutral', className, ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', tones[tone], className)} {...props} />;
}

const STATUS_TONE: Record<string, BadgeTone> = {
  active: 'success', approved: 'success', pending: 'warning', pending_approval: 'warning', rejected: 'danger', cancelled: 'neutral', suspended: 'warning',
  resigned: 'neutral', terminated: 'danger', disabled: 'danger', inactive: 'neutral',
  draft: 'neutral', open: 'info', closed: 'neutral', on_hold: 'warning', filled: 'success', hired: 'success',
  posted: 'success', paid: 'success', overpaid: 'warning', confirmed: 'info', sent: 'info', won: 'success', lost: 'danger', converted: 'success',
  completed: 'success', achieved: 'success', in_progress: 'info', planning: 'neutral',
  in_transit: 'warning', received: 'success', partially_received: 'warning', partially_delivered: 'warning', delivered: 'success',
  issued: 'info', partially_paid: 'warning', voided: 'danger', refunded: 'danger', partially_refunded: 'warning',
  synced: 'success', conflict: 'danger', matched: 'success', variance_warning: 'warning', mismatch: 'danger',
  finalized: 'success', acknowledged: 'success', calibrated: 'info', self_submitted: 'info', manager_submitted: 'info',
  present: 'success', absent: 'danger', late: 'warning', half_day: 'warning', on_leave: 'info', holiday: 'neutral', weekend: 'neutral',
  reconciled: 'success', reversed: 'neutral', scheduled: 'info',
};
export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{status.replace(/_/g, ' ')}</Badge>;
}

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-md bg-muted', className)} {...props} />;
}
