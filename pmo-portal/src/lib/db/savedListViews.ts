import { supabase } from '@/src/lib/supabase/client';
import { AppError, assertWriteLanded } from '@/src/lib/appError';
import type { Json, Tables } from '@/src/lib/supabase/database.types';

/**
 * Personal saved list views (#3280, the list block's data layer): one person's named setups
 * (filters, sort, group, columns, layout) per list key. org_id and user_id are NEVER among the
 * fields the app sends — the column defaults (auth_org_id()/auth.uid()) and the RLS WITH CHECK
 * (owner + org) stamp and pin them server-side. Rows other than the caller's own are never
 * returned (RLS is the enforcement authority; pgTAP 2956 proves the wall).
 */

/** The five dimensions a list block view restores, plus nothing else. */
export type SavedViewSortDirection = 'asc' | 'desc';
export type SavedViewLayout = 'table' | 'board' | 'calendar';

// ⚑ TYPE ALIASES, deliberately not interfaces: a config value is stored as jsonb, so these must
// stay assignable to `Json` — an interface has no implicit index signature and fails that check.
export type SavedViewSortSpec = {
  field: string;
  direction: SavedViewSortDirection;
};

export type SavedViewGroupSpec = {
  field: string;
  direction?: SavedViewSortDirection;
};

export type SavedViewFilterSpec = {
  field: string;
  op: string;
  /** A JSON-serialisable value — config is stored as jsonb verbatim. */
  value?: Json;
};

/**
 * The typed `config` jsonb. Stored and returned VERBATIM — this module never parses or reshapes
 * it; the list block (#3278) owns reading it into the toolbar. Extending a dimension is a
 * deliberate, additive change here so every stored view keeps applying.
 */
export type SavedViewConfig = {
  filters?: SavedViewFilterSpec[];
  sort?: SavedViewSortSpec[];
  group?: SavedViewGroupSpec | null;
  columns?: string[];
  layout?: SavedViewLayout;
};

/** The app's row projection: org_id/user_id are never read (RLS guarantees they are the caller's). */
export type SavedListViewRow = Omit<
  Tables<'saved_list_views'>,
  'org_id' | 'user_id' | 'config'
> & { config: SavedViewConfig };

/** Narrows a stored row to the projection: config is the app's typed shape, stored verbatim. */
type StoredSavedListView = Pick<
  Tables<'saved_list_views'>,
  'id' | 'list_key' | 'name' | 'config' | 'created_at' | 'updated_at'
>;

function toViewRow(row: StoredSavedListView): SavedListViewRow {
  return { ...row, config: row.config as SavedViewConfig };
}

/** The fields a save supplies. */
export type SavedListViewInput = {
  /** Which list the view belongs to (the list block's list identity, e.g. 'projects'). */
  listKey: string;
  name: string;
  config: SavedViewConfig;
};

/** A rename and/or re-save of the view's config; only the fields present are written. */
export type SavedListViewPatch = {
  name?: string;
  config?: SavedViewConfig;
};

/** Shape of a Postgrest/Postgres error we surface (only the fields we read). */
interface PostgrestErrorLike {
  message: string;
  code?: string;
}

/**
 * Throws an `AppError` preserving the verbatim message AND the Postgres error `code`
 * (e.g. `42501` RLS-rejected, `23505` the unique view name per person per list) so the
 * UI can classify the toast via `classifyMutationError`.
 */
function throwWrite(error: PostgrestErrorLike): never {
  throw new AppError(error.message, error.code);
}

const ROW_COLUMNS = 'id,list_key,name,config,created_at,updated_at';

/**
 * Explicit ceiling for one person's pills on one list (PostgREST's max_rows would truncate at
 * 1000 SILENTLY — bound the read instead, the FPR-12 rule).
 * ponytail: 200 views on one list. The read keeps the oldest 200, so the 201st+ disappears; only a
 * person who never deletes a view can reach it, and paging is the answer then, not now.
 */
export const SAVED_VIEWS_READ_LIMIT = 200;

/**
 * The caller's own saved views for ONE list key, in save order with an id tiebreak.
 * org_id/user_id are NEVER sent — RLS scopes the rows. A person's per-list views are
 * UI-created (save/rename/delete), so the read is one bounded ordered read, not paged.
 */
export async function listSavedListViews(listKey: string): Promise<SavedListViewRow[]> {
  const { data, error } = await supabase
    .from('saved_list_views')
    .select(ROW_COLUMNS)
    .eq('list_key', listKey)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(SAVED_VIEWS_READ_LIMIT);
  if (error) throwWrite(error);
  return (data ?? []).map(toViewRow);
}

/**
 * Save a view for a list. The payload object is built explicitly (no spread) so org_id and
 * user_id can never leak — the column defaults + saved_list_views_insert WITH CHECK are the
 * authority. Returns the stored row. Throws an `AppError` (code preserved, e.g. `23505` on a
 * duplicate view name for the same list) on failure.
 */
export async function createSavedListView(input: SavedListViewInput): Promise<SavedListViewRow> {
  const { data, error } = await supabase
    .from('saved_list_views')
    .insert({
      list_key: input.listKey,
      name: input.name,
      config: input.config,
    })
    .select(ROW_COLUMNS)
    .single();
  if (error) throwWrite(error);
  return toViewRow(data);
}

/**
 * Rename and/or re-save a view's config by id. Only the patch's present fields are written —
 * `updated_at` is NEVER sent: the `saved_list_views_touch_updated_at` trigger stamps it server-side
 * (a client timestamp cannot win). org_id/user_id are NEVER sent — RLS (owner + org, USING and
 * WITH CHECK) is the authority, so the write lands on zero rows for anybody else's view and
 * `assertWriteLanded` refuses silently-missed writes.
 */
export async function updateSavedListView(id: string, patch: SavedListViewPatch): Promise<void> {
  const payload: { name?: string; config?: SavedViewConfig } = {};
  if (patch.name !== undefined) payload.name = patch.name;
  if (patch.config !== undefined) payload.config = patch.config;
  const { data, error } = await supabase
    .from('saved_list_views')
    .update(payload)
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'View not found or you do not have permission to edit it.');
}

/**
 * Delete a view by id (the owner's rows only, at the RLS layer). org_id/user_id are NEVER
 * sent — RLS scopes the delete. Throws an `AppError` (code preserved) on failure.
 */
export async function deleteSavedListView(id: string): Promise<void> {
  const { data, error } = await supabase.from('saved_list_views').delete().eq('id', id).select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'View not found or you do not have permission to delete it.');
}
