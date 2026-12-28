'use client';

import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import * as React from 'react';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

type Kind = 'success' | 'error' | 'warning' | 'info';
interface ToastItem {
  id: number;
  kind: Kind;
  text: string;
}
interface ToastApi {
  success: (text: string) => void;
  warning: (text: string) => void;
  error: (e: unknown) => void;
  info: (text: string) => void;
}

const Ctx = React.createContext<ToastApi | null>(null);

const KIND_STYLES: Record<Kind, string> = {
  success: 'border-l-4 border-l-success border-border',
  error: 'border-l-4 border-l-destructive border-border',
  warning: 'border-l-4 border-l-warning border-border',
  info: 'border-l-4 border-l-primary border-border',
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const next = React.useRef(1);

  const push = React.useCallback((kind: Kind, text: string) => {
    const id = next.current++;
    setItems((cur) => [...cur.slice(-3), { id, kind, text }]);
    const duration = kind === 'error' ? 8000 : kind === 'warning' ? 6000 : 4000;
    window.setTimeout(() => setItems((cur) => cur.filter((t) => t.id !== id)), duration);
  }, []);

  const api = React.useMemo<ToastApi>(
    () => ({
      success: (t) => push('success', t),
      warning: (t) => push('warning', t),
      info: (t) => push('info', t),
      error: (e) => push('error', errorMessage(e)),
    }),
    [push],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
        role="region"
        aria-label="Notifications"
        aria-live="polite"
      >
        {items.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={cn(
              'pointer-events-auto flex items-start gap-2.5 rounded-lg border bg-card p-3.5 text-sm shadow-lg',
              KIND_STYLES[t.kind],
            )}
          >
            {t.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            ) : t.kind === 'error' ? (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
            ) : t.kind === 'warning' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            )}
            <span className="flex-1 break-words leading-snug text-foreground">{t.text}</span>
            <button
              type="button"
              aria-label="Dismiss"
              className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              onClick={() => setItems((cur) => cur.filter((x) => x.id !== t.id))}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const v = React.useContext(Ctx);
  if (!v) throw new Error('useToast must be used inside ToastProvider');
  return v;
}
