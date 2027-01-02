import { supabase } from '@/src/lib/supabase/client';

/**
 * Device-side copy of an unsaved NEW form (#3581, shared since #3570), the same mechanism as the site report draft: a phone call,
 * a reload or a look at another screen does not lose what the person typed. Files are never kept.
 * The key carries the form, organisation and user, and each copy carries the sign-in it was made in: a sign-out removes every copy,
 * and a copy from an earlier sign-in is never offered (so a draft written before a reload is not kept past a sign-out either).
 */
export const FORM_DRAFTS = {
  materialRequest: 'pmo:mrq:v1:new',
  purchaseRequest: 'pmo:form:v1:purchase-request',
  expenseClaim: 'pmo:form:v1:expense-claim',
  paymentRequest: 'pmo:form:v1:payment-request',
  stockMovement: 'pmo:form:v1:stock-movement',
} as const;
/** Every key that holds typed form text, the site report store's included. */
const SIGN_OUT_PREFIXES = ['pmo:mrq:v1:', 'pmo:form:v1:', 'pmo:dsr:v1:'];
export const FORM_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** `form` is one of FORM_DRAFTS, with a suffix when the same form opens from different starting points. */
export interface FormDraftScope { form: string; orgId: string; userId: string; signInAt: string }
interface Stored { draft: unknown; signInAt: string; savedAt: number }

/** One person's copy of one form. The sign-in is not part of it: a new sign-in replaces the copy, it does not add one. */
export const formDraftKey = (s: Pick<FormDraftScope, 'form' | 'orgId' | 'userId'>) => `${s.form}:${s.orgId}:${s.userId}`;
function store(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export function loadFormDraft<T>(scope: FormDraftScope, isDraft: (d: unknown) => d is T, now = Date.now()): { draft: T; savedAt: number } | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(formDraftKey(scope));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Stored>;
    if (!isDraft(v.draft) || v.signInAt !== scope.signInAt || typeof v.savedAt !== 'number' || now - v.savedAt > FORM_DRAFT_MAX_AGE_MS) {
      s.removeItem(formDraftKey(scope));
      return null;
    }
    return { draft: v.draft, savedAt: v.savedAt };
  } catch { return null; }
}

export function saveFormDraft(scope: FormDraftScope, draft: unknown, now = Date.now()): void {
  try {
    store()?.setItem(formDraftKey(scope), JSON.stringify({ draft, signInAt: scope.signInAt, savedAt: now } satisfies Stored));
  } catch { /* storage full or blocked: the in-page form still holds the values */ }
}

export function clearFormDraft(scope: Pick<FormDraftScope, 'form' | 'orgId' | 'userId'>): void {
  try { store()?.removeItem(formDraftKey(scope)); } catch { /* nothing to clear */ }
}

/** Removes every kept form on this device. Called on sign-out. */
export function clearAllFormDrafts(): void {
  const s = store();
  if (!s) return;
  try {
    for (let i = s.length - 1; i >= 0; i--) { const k = s.key(i); if (k && SIGN_OUT_PREFIXES.some((p) => k.startsWith(p))) s.removeItem(k); }
  } catch { /* nothing to clear */ }
}

let watching = false;
/** Starts once, with the app: a sign-out on any screen removes the kept copies, also those written before a reload. */
export function watchSignOutForFormDrafts(): void {
  if (watching) return;
  watching = true;
  supabase.auth?.onAuthStateChange?.((event?: string) => { if (event === 'SIGNED_OUT') clearAllFormDrafts(); });
}
