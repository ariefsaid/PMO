import { useCallback, useEffect, useState } from 'react';
import type { AuthContextValue } from '@/src/auth/AuthContext';
import { clearFormDraft, formDraftKey, loadFormDraft, saveFormDraft, watchSignOutForFormDrafts, type FormDraftScope } from './store';

export interface FormDraft {
  /** When the copy on screen was kept; null when the form started empty. */
  restoredAt: number | null;
  /** Removes this form's copy: it was saved, discarded or started over. Does nothing while the form is not enabled. */
  clear: () => void;
}

/**
 * Keeps a NEW form through an interruption (#3570). Call it after the form's own state.
 * `value` is what the form holds now, or null when nothing in it is worth keeping. It is written on every change.
 * `apply` puts a kept copy into the form's state; it gets null when the form must go back to empty, because an open form
 * passed to another person, organisation or starting point. It runs while rendering, so it may only set state.
 */
export function useFormDraft<T>({ who, form, enabled = true, value, isDraft, apply }: {
  /** The signed-in person, from useAuth. Nothing is kept or restored without one. */
  who: Pick<AuthContextValue, 'currentUser' | 'session'> | null | undefined; form: string; enabled?: boolean; value: T | null; isDraft: (d: unknown) => d is T; apply: (draft: T | null) => void;
}): FormDraft {
  const orgId = who?.currentUser?.org_id;
  const userId = who?.session?.user?.id;
  const signInAt = who?.session?.user?.last_sign_in_at ?? '';
  const scope: FormDraftScope | null = enabled && orgId && userId ? { form, orgId, userId, signInAt } : null;
  const key = scope ? formDraftKey(scope) : '';
  // Whose form the state on screen is. A new sign-in time for the same person keeps it.
  const [heldKey, setHeldKey] = useState('');
  const [restoredAt, setRestoredAt] = useState<number | null>(null);
  if (scope && heldKey !== key) {
    const kept = loadFormDraft(scope, isDraft);
    setHeldKey(key);
    setRestoredAt(kept?.savedAt ?? null);
    if (kept) apply(kept.draft);
    else if (heldKey) apply(null);
  }
  useEffect(() => { watchSignOutForFormDrafts(); }, []);
  const content = value === null ? '' : JSON.stringify(value);
  useEffect(() => {
    if (!scope || heldKey !== key) return;
    if (content) saveFormDraft(scope, JSON.parse(content));
    else clearFormDraft(scope);
  }, [key, signInAt, heldKey, content]); // eslint-disable-line react-hooks/exhaustive-deps -- scope is rebuilt each render; key and signInAt stand for it
  const clear = useCallback(() => {
    if (!enabled) return;
    if (orgId && userId) clearFormDraft({ form, orgId, userId });
    setRestoredAt(null);
  }, [enabled, form, orgId, userId]);
  return { restoredAt, clear };
}
