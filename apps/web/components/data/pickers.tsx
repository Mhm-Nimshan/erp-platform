'use client';

import * as React from 'react';
import { Input, Select } from '@/components/ui/input';
import { useEmployeeSearch } from '@/lib/queries';

/**
 * Pick an employee: type to search, choose from the matches. `selectedLabel` keeps the current choice visible
 * even when it is not among the current matches.
 */
export function EmployeePicker({
  id, value, onChange, selectedLabel, excludeId, placeholder = 'Search by name or number', allowNone = true, invalid,
}: {
  id: string;
  value: string;
  onChange: (id: string, label: string) => void;
  selectedLabel?: string | null;
  excludeId?: string;
  placeholder?: string;
  allowNone?: boolean;
  invalid?: boolean;
}) {
  const [text, setText] = React.useState('');
  const [debounced, setDebounced] = React.useState('');
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  const results = useEmployeeSearch(debounced);
  const options = (results.data ?? []).filter((e) => e.id !== excludeId);
  const hasSelected = options.some((o) => o.id === value);
  return (
    <div className="flex flex-col gap-1.5">
      <Input type="search" aria-label="Search employees" placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
      <Select id={id} aria-invalid={invalid || undefined} value={value} onChange={(e) => {
        const o = options.find((x) => x.id === e.target.value);
        onChange(e.target.value, o ? `${o.fullName} (${o.employeeNo})` : '');
      }}>
        {allowNone ? <option value="">None</option> : <option value="">Select an employee</option>}
        {value && !hasSelected ? <option value={value}>{selectedLabel ?? value}</option> : null}
        {options.map((e) => (
          <option key={e.id} value={e.id}>{e.fullName} ({e.employeeNo})</option>
        ))}
      </Select>
    </div>
  );
}
