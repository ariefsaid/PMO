import { supabase } from '@/src/lib/supabase/client';

/**
 * Device-side copy of an unsaved NEW material request (#3581), the same mechanism as the site report draft: a phone call or a
 * look at another screen does not lose what the person chose. Only what the form already holds is kept: record ids, the
 * chosen project's name and code, quantities, dates and the person's own note and reasons. No prices.
 * The key carries organisation and user, and each copy carries the sign-in it was made in: a sign-out removes every copy,
 * and a copy from an earlier sign-in is never offered (so a draft written before a reload is not kept past a sign-out either).
 */
const PREFIX = 'pmo:mrq:v1:new';
export const MATERIAL_REQUEST_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface MaterialRequestDraftScope { orgId: string; userId: string; signInAt: string }
export interface MaterialRequestDraftLine { itemId: string; quantity: string; reason: string }
export interface MaterialRequestDraft {
  projectId: string;
  project: { id: string; name: string; short_name: string | null; code: string | null } | null;
  workOrderId: string; sectionId: string; neededBy: string; toWarehouseId: string; note: string;
  lines: MaterialRequestDraftLine[];
}
interface Stored { draft: MaterialRequestDraft; signInAt: string; savedAt: number }

const key = (s: Pick<MaterialRequestDraftScope, 'orgId' | 'userId'>) => `${PREFIX}:${s.orgId}:${s.userId}`;
function store(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}
const str = (v: unknown) => typeof v === 'string';
const isDraft = (d: unknown): d is MaterialRequestDraft => {
  const x = d as Partial<MaterialRequestDraft> | null;
  return !!x && ['projectId', 'workOrderId', 'sectionId', 'neededBy', 'toWarehouseId', 'note'].every((k) => str((x as Record<string, unknown>)[k]))
    && Array.isArray(x.lines) && x.lines.every((l) => !!l && str(l.itemId) && str(l.quantity) && str(l.reason));
};
/** A form with nothing chosen or typed is not worth keeping. */
export const isEmptyMaterialRequestDraft = (d: MaterialRequestDraft) =>
  !d.projectId && !d.note.trim() && d.lines.every((l) => !l.itemId && !l.quantity.trim() && !l.reason.trim());

export function loadMaterialRequestDraft(scope: MaterialRequestDraftScope, now = Date.now()): { draft: MaterialRequestDraft; savedAt: number } | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(key(scope));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Stored>;
    if (!isDraft(v.draft) || v.signInAt !== scope.signInAt || typeof v.savedAt !== 'number' || now - v.savedAt > MATERIAL_REQUEST_DRAFT_MAX_AGE_MS) {
      s.removeItem(key(scope));
      return null;
    }
    return { draft: v.draft, savedAt: v.savedAt };
  } catch { return null; }
}

export function saveMaterialRequestDraft(scope: MaterialRequestDraftScope, draft: MaterialRequestDraft, now = Date.now()): void {
  try {
    if (isEmptyMaterialRequestDraft(draft)) store()?.removeItem(key(scope));
    else store()?.setItem(key(scope), JSON.stringify({ draft, signInAt: scope.signInAt, savedAt: now } satisfies Stored));
  } catch { /* storage full or blocked: the in-page form still holds the values */ }
}

export function clearMaterialRequestDraft(scope: Pick<MaterialRequestDraftScope, 'orgId' | 'userId'>): void {
  try { store()?.removeItem(key(scope)); } catch { /* nothing to clear */ }
}

/** Removes every kept new-request copy on this device. Called on sign-out. */
export function clearAllMaterialRequestDrafts(): void {
  const s = store();
  if (!s) return;
  try {
    for (let i = s.length - 1; i >= 0; i--) { const k = s.key(i); if (k?.startsWith(PREFIX)) s.removeItem(k); }
  } catch { /* nothing to clear */ }
}

let watching = false;
/** Starts once, when the form first loads: a sign-out from anywhere in the app removes the kept copies. */
export function watchSignOutForMaterialRequestDrafts(): void {
  if (watching) return;
  watching = true;
  supabase.auth?.onAuthStateChange?.((event?: string) => { if (event === 'SIGNED_OUT') clearAllMaterialRequestDrafts(); });
}
