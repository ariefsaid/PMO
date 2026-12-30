import { useCallback, useEffect, useMemo, useState } from 'react';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The draft of a small record that saves on its own (#2989). One rule for unsaved changes: a refetch never discards an
 * edit. A field the person has not touched follows the saved value; an edited field stays as typed. A field may hold
 * parts (one language with its singular and plural); it is then kept or replaced whole.
 *
 * `keepEdits` false takes the saved value over any edit, which the wording cards do outside Administration.
 */
export function useFollowedDraft<T extends object>(saved: T, keepEdits = true) {
  const snapshot = JSON.stringify(saved);
  // The same words in a new object are not a change.
  const latest = useMemo(() => JSON.parse(snapshot) as T, [snapshot]);
  const [state, setState] = useState({ draft: latest, baseline: latest });

  useEffect(() => {
    setState((old) => {
      const draft = { ...latest };
      if (keepEdits) {
        for (const key of Object.keys(latest) as (keyof T)[]) {
          if (!same(old.draft[key], old.baseline[key])) draft[key] = old.draft[key];
        }
      }
      return same(draft, old.draft) && same(latest, old.baseline) ? old : { draft, baseline: latest };
    });
  }, [latest, keepEdits]);

  const setDraft = useCallback((next: T | ((draft: T) => T)) =>
    setState((old) => ({ ...old, draft: typeof next === 'function' ? (next as (draft: T) => T)(old.draft) : next })), []);
  /** Call after a successful save with the values that were sent. What was typed while the save ran stays unsaved. */
  const accept = useCallback((sent: T) => setState((old) => ({ ...old, baseline: sent })), []);

  return { draft: state.draft, baseline: state.baseline, setDraft, accept };
}
