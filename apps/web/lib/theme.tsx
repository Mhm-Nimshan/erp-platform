'use client';

import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';

const KEY = 'erp.theme';

/** Runs before first paint (inlined in the root layout) so there is no flash of the wrong theme. */
export const themeInitScript = `try{var t=localStorage.getItem('${KEY}');if(!t){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}document.documentElement.classList.toggle('dark',t==='dark')}catch(e){}`;

/** The class on <html> is the single source of truth; the icon is swapped with CSS so no state has to mirror it. */
export function ThemeToggle() {
  const flip = () => {
    const dark = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem(KEY, dark ? 'dark' : 'light'); // a display preference only, never a credential
    } catch {
      /* storage blocked: the choice applies for this page view */
    }
  };
  return (
    <Button variant="ghost" size="icon" onClick={flip} aria-label="Toggle light and dark theme">
      <Moon className="h-4 w-4 dark:hidden" aria-hidden="true" />
      <Sun className="hidden h-4 w-4 dark:block" aria-hidden="true" />
    </Button>
  );
}
