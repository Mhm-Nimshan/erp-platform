'use client';

import { Search, X } from 'lucide-react';
import * as React from 'react';
import { Input } from '@/components/ui/input';

/** Search input that reports the value after a short pause, so the URL and API are not hit on every key. */
export function SearchBox({
  value,
  onChange,
  placeholder = 'Search',
  label = 'Search',
  delay = 350,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  label?: string;
  delay?: number;
}) {
  const [text, setText] = React.useState(value);
  const [seen, setSeen] = React.useState(value);
  if (value !== seen) {
    // The URL changed from outside (back button, reset): adopt it.
    setSeen(value);
    setText(value);
  }
  React.useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text), delay);
    return () => clearTimeout(t);
  }, [text, value, onChange, delay]);

  return (
    <div className="relative w-full sm:max-w-xs">
      <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        className="pl-8 pr-8"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {text ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setText('');
            onChange('');
          }}
          className="absolute right-2 top-2 rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
