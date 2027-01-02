import { supabase } from '@/src/lib/supabase/client';
import { SERVER_SESSION_STALE_TIME } from '@/src/lib/queryPolicies';

/**
 * ONE shared organisation read per session (#3051). Setting readers that fire in the same moment (a screen asking
 * for five switches, the shell asking for the leave and module settings) share ONE `organizations` request: each asks
 * for its columns, the union is selected once (with the shell's own columns, `SHELL_ORG_COLUMNS`, whenever one of them is asked for), and every
 * reader takes its own columns from the row. A reader of the shell's columns that asks a moment later (currency and
 * locale, lifecycle, leave, people-and-crews module) takes them from that row for the session instead of asking again.
 * Any other setting is always read fresh. The share is dropped on a sign-in, sign-out or token change and on every
 * mutation (a saved setting reads back new), and a read that began before such a moment is never kept. The same table
 * grant and row policy apply, so each caller reads what it read before.
 *
 * The shared read uses only `.select(columns)`. If it fails in any way (an error, a thrown exception, an
 * unexpected response), each reader runs its own single read exactly as it did before, so one failure cannot
 * take every setting down. Readers get `{ data, error }` as the single query returned.
 */
type Row = Record<string, unknown>;
type Failure = { message: string; code?: string };
export interface OrgRead<T = Row> { data: T | null; error: Failure | null }
interface Shared { rows: Row[] | null; error: Failure | null; readers: number }

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null;
interface Batch { columns: Set<string>; readers: number; strict: boolean; result: Promise<Shared> }
let open: Batch | null = null;

/**
 * The columns every signed-in screen needs in its first second (currency and locale, lifecycle, leave, people-and-crews
 * module, and the clearance and payment request switches that the rail reads on every page, #3275). The management switch is read
 * on Home; it retains the same five-minute freshness as its existing query. Every shared read fetches
 * them with whatever else was asked, so one request serves the shell's readers.
 */
export const SHELL_ORG_COLUMNS = [
  'default_currency', 'default_locale', 'default_number_locale', 'default_timezone', 'lifecycle_state',
  'leave_requests_enabled', 'leave_approver_role', 'module_people_crews', 'module_site_day', 'clearance_checklist_enabled',
  'management_views_enabled', 'payment_requests_enabled',
] as const;

/** How long a finished read serves later readers of columns it already holds. */
const SHARE_MS = Infinity;
interface Recent { at: number; columns: Set<string>; result: Promise<Shared> }
let recent: Recent[] = [];
let epoch = 0;
let watchingAuth = false;

/** Seed caller-visible shell columns; existing auth and mutation boundaries expire them. */
export function seedOrgReads(row: Record<string, unknown>): void {
  watchAuth();
  const columns = new Set(Object.keys(row));
  const uncovered = recent.filter((entry) => [...entry.columns].some((column) => !columns.has(column)));
  recent = [{ at: Date.now(), columns, result: Promise.resolve({ rows: [row], error: null, readers: 1 }) }, ...uncovered];
}

/** Forget every kept read; a read already in flight is not kept when it lands. */
export function invalidateOrgReads(): void {
  epoch += 1;
  recent = [];
}

let lastUserId: string | null | undefined; // undefined: none seen yet; null: signed out
/**
 * The listener's start-up calls (INITIAL_SESSION, and SIGNED_IN / TOKEN_REFRESHED for the session already in use) change
 * nothing the kept read depends on: the organisation is the same. A different user, a sign-out or a profile change drops it.
 */
function watchAuth(): void {
  if (watchingAuth) return;
  watchingAuth = true;
  supabase.auth?.onAuthStateChange?.((event?: string, session?: { user?: { id?: string } } | null) => {
    const userId = session?.user?.id;
    const same = userId !== undefined && (lastUserId === undefined || lastUserId === userId);
    if (userId !== undefined) lastUserId = userId;
    else if (event === 'SIGNED_OUT') lastUserId = null;
    if (event === 'INITIAL_SESSION' || (same && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED'))) return;
    invalidateOrgReads();
  });
}

/** Only the shell's own columns are ever served from a kept read; every other setting is read fresh, as before. */
const SHELL_SET: ReadonlySet<string> = new Set(SHELL_ORG_COLUMNS);

function kept(columns: readonly string[]): Promise<Shared> | null {
  if (!columns.every((c) => SHELL_SET.has(c))) return null;
  const now = Date.now();
  recent = recent.filter((r) => now - r.at < SHARE_MS);
  const hit = recent.find((r) => columns.every((c) => r.columns.has(c))
    && (!columns.includes('management_views_enabled') || now - r.at < SERVER_SESSION_STALE_TIME));
  return hit ? hit.result : null;
}

function join(columns: readonly string[], strict: boolean): Promise<Shared> {
  watchAuth();
  if (!open) {
    const hit = kept(columns);
    if (hit) return hit;
    const startedAt = epoch; // a read that begins before an invalidation is not kept
    const batch: Batch = {
      columns: new Set(), readers: 0, strict: false,
      result: new Promise<Shared>((resolve) => {
        setTimeout(async () => {
          if (open === batch) open = null; // later readers start a new batch
          const readers = batch.readers;
          try {
            // A read that includes any shell column carries all of them and two rows, so any later reader of those is served from it.
            const shell = [...batch.columns].some((c) => SHELL_SET.has(c));
            const asked = new Set(shell ? [...batch.columns, ...SHELL_ORG_COLUMNS] : batch.columns);
            // The read is shared from the moment it starts (a reader arriving while it is in flight waits for it).
            const entry: Recent | null = shell && startedAt === epoch ? { at: Date.now(), columns: asked, result: batch.result } : null;
            if (entry) recent.push(entry);
            const drop = () => { recent = recent.filter((r) => r !== entry); };
            // Two rows only when a reader must see a second visible organisation (the `.maybeSingle()` readers).
            const res = await supabase.from('organizations').select([...asked].join(',')).limit(shell || batch.strict ? 2 : 1);
            if (!res || !('data' in res)) { drop(); resolve({ rows: null, error: null, readers }); return; }
            if (res.error) { drop(); resolve({ rows: null, error: res.error, readers }); return; }
            const rows: Row[] = [];
            const list: unknown[] = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
            for (const row of list) if (isRow(row)) rows.push(row);
            resolve({ rows, error: null, readers });
          } catch {
            recent = recent.filter((r) => r.result !== batch.result);
            resolve({ rows: null, error: null, readers });
          }
        }, 0);
      }),
    };
    open = batch;
  }
  for (const column of columns) open.columns.add(column);
  open.readers += 1;
  if (strict) open.strict = true;
  return open.result;
}

/**
 * A throw or an unusable response always sends the reader to its own read. A returned database error does so only when
 * other readers shared the batch (one bad column must not fail them all); a lone reader just gets its own error back.
 */
const needsOwnRead = (shared: Shared): boolean => shared.rows === null && (shared.error === null || shared.readers > 1);

/** The reader's own single read, as it was before batching. */
async function single(columns: readonly string[], opts: { strict: boolean; limit: boolean }): Promise<OrgRead> {
  const list = columns.join(',');
  if (!opts.strict) {
    const { data, error } = await supabase.from('organizations').select(list).limit(1);
    return { data: Array.isArray(data) && isRow(data[0]) ? data[0] : null, error };
  }
  const query = supabase.from('organizations').select(list);
  const { data, error } = await (opts.limit ? query.limit(1) : query).maybeSingle();
  return { data: isRow(data) ? data : null, error };
}

/** The first visible organisation's row with the given columns (the `.limit(1)` read); `data` is null when none is visible. */
export async function readOrgColumns<T = Row>(columns: readonly string[], ): Promise<OrgRead<T>> {
  const shared = await join(columns, false);
  if (needsOwnRead(shared)) return (await single(columns, { strict: false, limit: true })) as OrgRead<T>;
  if (shared.error) return { data: null, error: shared.error };
  return { data: (shared.rows?.[0] as T | undefined) ?? null, error: null };
}

/**
 * As `readOrgColumns`, but two visible organisations is an error, as `.maybeSingle()` returned.
 * `limit` says whether the reader's own single read also used `.limit(1)` (it only matters on the fallback).
 */
export async function readOrgColumnsStrict<T = Row>(columns: readonly string[], opts: { limit?: boolean } = {}): Promise<OrgRead<T>> {
  const shared = await join(columns, true);
  if (needsOwnRead(shared)) return (await single(columns, { strict: true, limit: opts.limit ?? false })) as OrgRead<T>;
  if (shared.error) return { data: null, error: shared.error };
  if (shared.rows && shared.rows.length > 1) {
    return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' } };
  }
  return { data: (shared.rows?.[0] as T | undefined) ?? null, error: null };
}
