import * as React from 'react';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-lg border border-border bg-card text-card-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)]',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1 border-b border-border/80 px-4 py-3.5 sm:px-5', className)} {...props} />;
}

export function CardTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-[15px] font-semibold tracking-tight text-foreground', className)} {...props} />;
}

export function CardDescription({ className, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-xs leading-relaxed text-muted-foreground sm:text-sm', className)} {...props} />;
}

export function CardContent({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-4 py-4 sm:px-5', className)} {...props} />;
}

export function CardFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex items-center justify-between gap-2 border-t border-border/80 bg-muted/25 px-4 py-3 sm:px-5', className)}
      {...props}
    />
  );
}

const tones = {
  neutral: 'bg-muted text-muted-foreground ring-border/80',
  success: 'bg-success/10 text-success ring-success/25',
  warning: 'bg-warning/10 text-warning ring-warning/25',
  danger: 'bg-destructive/10 text-destructive ring-destructive/25',
  info: 'bg-accent text-accent-foreground ring-primary/20',
} as const;

const dotTones = {
  neutral: 'bg-muted-foreground',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-destructive',
  info: 'bg-primary',
} as const;

export type BadgeTone = keyof typeof tones;

export function Badge({
  tone = 'neutral',
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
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
  cleared: 'success', deposited: 'info', endorsed: 'info', bounced: 'danger', stopped: 'warning', overdue: 'danger',
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = STATUS_TONE[status] ?? 'neutral';
  return (
    <Badge tone={tone} className={cn('capitalize', className)}>
      <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dotTones[tone])} aria-hidden="true" />
      {status.replace(/_/g, ' ')}
    </Badge>
  );
}

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-md bg-muted', className)} {...props} />;
}
