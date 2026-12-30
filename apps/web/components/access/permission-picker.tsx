'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { Checkbox, Input } from '@/components/ui/input';
import type { Permission } from '@/lib/types';
import { humanize } from '@/lib/utils';

function groupPermissions(perms: Permission[]): [string, Permission[]][] {
  const groups = new Map<string, Permission[]>();
  for (const p of perms) {
    const g = p.key.split('.')[0] ?? 'other';
    groups.set(g, [...(groups.get(g) ?? []), p]);
  }
  return [...groups.entries()];
}

export interface PermissionPickerProps {
  permissions: Permission[];
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  /** Permissions the signed-in user may hand out; others can only be switched off. */
  canGrant: (key: string) => boolean;
  readOnly?: boolean;
  /** What the user's roles give them: differences are marked "Added" / "Removed". */
  baseline?: ReadonlySet<string>;
}

/** Searchable permission checklist grouped by module, with select/clear for everything shown or one module. */
export function PermissionPicker({ permissions, selected, onChange, canGrant, readOnly = false, baseline }: PermissionPickerProps) {
  const [q, setQ] = React.useState('');
  const needle = q.trim().toLowerCase();
  const visible = needle ? permissions.filter((p) => p.key.toLowerCase().includes(needle) || p.description.toLowerCase().includes(needle)) : permissions;

  const setAll = (perms: Permission[], on: boolean) => {
    const next = new Set(selected);
    for (const p of perms) {
      if (!on) next.delete(p.key);
      else if (canGrant(p.key)) next.add(p.key);
    }
    onChange(next);
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Input className="min-w-40 flex-1" type="search" aria-label="Search permissions" placeholder="Search permissions" value={q} onChange={(e) => setQ(e.target.value)} />
        {!readOnly ? (
          <>
            <Button size="sm" variant="secondary" onClick={() => setAll(visible, true)}>{needle ? 'Select shown' : 'Select all'}</Button>
            <Button size="sm" variant="secondary" onClick={() => setAll(visible, false)}>{needle ? 'Clear shown' : 'Clear all'}</Button>
          </>
        ) : null}
      </div>
      <div className="max-h-[45vh] space-y-4 overflow-y-auto rounded-md border border-border p-3">
        {visible.length === 0 ? <p className="text-sm text-muted-foreground">No permissions match.</p> : null}
        {groupPermissions(visible).map(([group, perms]) => {
          const count = perms.filter((p) => selected.has(p.key)).length;
          const all = count === perms.length;
          return (
            <fieldset key={group}>
              <legend className="flex w-full items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
                {!readOnly ? (
                  <Checkbox
                    aria-label={`All ${humanize(group)} permissions`}
                    checked={all}
                    ref={(el) => { if (el) el.indeterminate = count > 0 && !all; }}
                    onChange={() => setAll(perms, !all)}
                  />
                ) : null}
                {humanize(group)} ({count}/{perms.length})
              </legend>
              <div className="mt-1 grid gap-1 sm:grid-cols-2">
                {perms.map((p) => {
                  const on = selected.has(p.key);
                  const changed = baseline !== undefined && baseline.has(p.key) !== on;
                  return (
                    <label key={p.key} className="flex items-start gap-2 text-sm" title={p.description}>
                      <Checkbox
                        className="mt-0.5"
                        checked={on}
                        disabled={readOnly || (!on && !canGrant(p.key))}
                        onChange={(e) => setAll([p], e.target.checked)}
                      />
                      <span>
                        <span className="font-mono text-xs">{p.key}</span>
                        {changed ? <Badge className="ml-1.5" tone={on ? 'success' : 'danger'}>{on ? 'Added' : 'Removed'}</Badge> : null}
                        <span className="block text-xs text-muted-foreground">{p.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}
