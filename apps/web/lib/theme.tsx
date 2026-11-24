'use client';

import { Moon, Sun } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';

type Theme = 'light' | 'dark';
const KEY = 'erp.theme';

/** Runs before first paint (inlined in the root layout) so there is no flash of the wrong theme. */
export const themeInitScript = `try{var t=localStorage.getItem('${KEY}');if(!t){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.classList.toggle('dark',t==='dark')}catch(e){}`;

export function ThemeToggle() {
  const [theme, setTheme] = React.useState<Theme>('light');
  React.useEffect(() => {
    setTheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
  }, []);
  const flip = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem(KEY, next); // a display preference only, never a credential
    } catch {
      /* storage blocked: the choice applies for this page view */
    }
    setTheme(next);
  };
  return (
    <Button variant="ghost" size="icon" onClick={flip} aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}>
      {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
    </Button>
  );
}
