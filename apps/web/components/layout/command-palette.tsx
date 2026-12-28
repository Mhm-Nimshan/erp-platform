'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, CornerDownLeft, Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { visibleGroups } from '@/lib/nav';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';

interface CommandItem {
  id: string;
  label: string;
  group: string;
  href: string;
  keywords: string;
}

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { can } = useSession();
  const router = useRouter();
  const [query, setQuery] = React.useState('');
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const items = React.useMemo<CommandItem[]>(() => {
    const groups = visibleGroups(can);
    const out: CommandItem[] = [];
    for (const g of groups) {
      for (const item of g.items) {
        out.push({
          id: item.href,
          label: item.label,
          group: g.title,
          href: item.href,
          keywords: [item.label, g.title, ...(item.keywords ?? [])].join(' ').toLowerCase(),
        });
        if (item.subItems) {
          for (const sub of item.subItems) {
            out.push({
              id: `${item.href}::${sub.label}`,
              label: `${item.label} → ${sub.label}`,
              group: g.title,
              href: sub.href,
              keywords: [item.label, sub.label, g.title, ...(sub.keywords ?? []), ...(item.keywords ?? [])].join(' ').toLowerCase(),
            });
          }
        }
      }
    }
    return out;
  }, [can]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 12);
    const tokens = q.split(/\s+/);
    return items.filter((it) => tokens.every((tok) => it.keywords.includes(tok))).slice(0, 14);
  }, [items, query]);

  const safeActiveIndex = filtered.length === 0 ? 0 : Math.min(activeIndex, filtered.length - 1);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const navigate = (href: string) => {
    onOpenChange(false);
    setQuery('');
    router.push(href);
  };

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length === 0 ? 0 : (i + 1) % filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length));
    } else if (e.key === 'Enter' && filtered[safeActiveIndex]) {
      e.preventDefault();
      navigate(filtered[safeActiveIndex]!.href);
    }
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setQuery('');
          setActiveIndex(0);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="erp-overlay-in fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[1px]" />
        <Dialog.Content
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
          className="erp-dialog-in fixed left-1/2 top-[18%] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
        >
          <Dialog.Title className="sr-only">Quick navigation</Dialog.Title>
          <Dialog.Description className="sr-only">Search ERP modules, workspaces, and reports</Dialog.Description>
          <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={onInputKeyDown}
              placeholder="Jump to module, report, or workspace..."
              aria-label="Search modules and workspaces"
              className="flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
            <kbd className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block">
              ESC
            </kbd>
          </div>

          <div className="max-h-80 overflow-y-auto p-1.5" role="listbox" aria-label="Navigation results">
            {filtered.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">No matching modules or workspaces found.</p>
            ) : (
              filtered.map((item, idx) => {
                const selected = idx === safeActiveIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => navigate(item.href)}
                    className={cn(
                      'flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                      selected ? 'bg-accent text-accent-foreground' : 'text-foreground hover:bg-muted/60',
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{item.label}</p>
                      <p className="text-xs text-muted-foreground">{item.group}</p>
                    </div>
                    {selected ? (
                      <CornerDownLeft className="h-3.5 w-3.5 shrink-0 opacity-75" aria-hidden="true" />
                    ) : (
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-40" aria-hidden="true" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-border bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
            <span>Use ↑ ↓ to navigate, Enter to open</span>
            <span>Permission-scoped results</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
