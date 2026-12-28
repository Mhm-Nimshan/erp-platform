'use client';

import * as React from 'react';

/**
 * Warns the user before closing or refreshing the browser tab when a form has unsaved edits.
 * Pass `dirty` (e.g. from react-hook-form `formState.isDirty` or custom state).
 */
export function useUnsavedChanges(dirty: boolean) {
  React.useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
}
