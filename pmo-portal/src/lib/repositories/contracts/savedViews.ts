import type {
  SavedListViewInput,
  SavedListViewPatch,
  SavedListViewRow,
} from '@/src/lib/db/savedListViews';

/**
 * Personal saved list views (#3280): one person's named setups per list key. Every method is
 * RLS-scoped to the caller's own rows in their own org — there is no Admin override (views are
 * personal, map #3277 rule 4), so a foreign id simply lands on zero rows.
 */
export interface SavedListViewRepository {
  /** The caller's own saved views for one list key, in save order (config included — the pill applies it). */
  list(listKey: string): Promise<SavedListViewRow[]>;
  /** Save a view for a list (org_id + user_id stamped by RLS, never sent). */
  create(input: SavedListViewInput): Promise<SavedListViewRow>;
  /** Rename and/or re-save a view's config (only the patch's present fields are written). */
  update(id: string, patch: SavedListViewPatch): Promise<void>;
  /** Delete a view (the owner's rows only, at the RLS layer). */
  delete(id: string): Promise<void>;
}
