/**
 * The shared PAGED PostgREST reads (the money-honesty paging seam).
 *
 * PostgREST refuses to return more than `db-max-rows` rows in ONE response (`supabase/config.toml`
 * `max_rows = 1000`; 1000 is also Supabase Cloud's default "Max rows") and signals NOTHING when it
 * truncates: HTTP 200, a short body, `error === null`. So any read whose CORRECTNESS depends on
 * seeing the WHOLE set is not merely incomplete past 1000 rows — it is silently WRONG:
 *
 *   • a money SUM understates spend and then presents the shortfall as a dated, known figure
 *     (`erpnext/actualsSnapshot.ts` — Luna audit round 8 HIGH-1);
 *   • a "have I already stored this?" guard goes INERT, because every unseen row looks new
 *     (`erpnext/ledgerMirrorFeed.ts` — round 8 MEDIUM-1);
 *   • a client-side search answers "no match" for a record that exists (`db/revenue.ts`, the
 *     read-model audit that first found this class).
 *
 * This module is the ONE place those scopes share, rather than the fourth hand-rolled paging loop.
 * It is dependency-free and DENO-importable (relative `.ts` imports only), so the adapter seam —
 * imported by both Vitest and the sweep edge function — can use it.
 *
 * ── WHICH LOOP TO USE ───────────────────────────────────────────────────────────────────────────
 * Both require a TOTAL, STABLE `ORDER BY` on a unique column (the row's `id`): Postgres guarantees no
 * row order across statements, so an unordered paged scan can return one row twice and miss another.
 * They differ in what they survive:
 *
 *   `fetchAllPages`         — OFFSET (`.range(from, to)`). Repeatable, but NOT concurrency-safe: a row
 *                             INSERTED between two page reads with a lower-sorting id shifts every
 *                             later row one slot right, so the next page re-reads the row already
 *                             counted at the end of the previous one. Correct for a read of a set
 *                             nothing is writing during the scan, and for LIST reads where a
 *                             one-row wobble is cosmetic.
 *
 *   `fetchAllRowsByKeyset`  — KEYSET (`.gt('id', cursor).limit(n)`). The cursor names the row to
 *                             RESUME AFTER, so a concurrent write can neither duplicate nor skip a
 *                             row already scanned. **Every MONEY SUM uses this one** — a duplicated
 *                             row is double-counted spend, which is worse than the truncation the
 *                             paging exists to fix. (This is the repo's own round-6 NIT-2 ruling for
 *                             `getRevenueByProject`; audit round 8 applied it to the ERP mirrors,
 *                             where the 5-minute sweep cron has no single-flight guard and a slow
 *                             backfill tick therefore overlaps the next tick's scan — precisely in
 *                             the >1000-row regime that makes any of this matter.)
 */
import { AppError, toAppError } from './appError.ts';

/**
 * One page's worth of rows.
 *
 * ⚑ Audit round 9 (MED-1) — THIS CONSTANT IS LOAD-BEARING AND ITS SAFETY IS CONDITIONAL. Both loops
 * stop on a SHORT page, which is only sound while `PAGE_SCAN_SIZE <= db-max-rows`. If a deployment
 * ever lowered `db-max-rows` beneath it, EVERY page would come back short, every scan would stop after
 * page 1, and every paged money read would silently truncate — with all tests green, because the fakes
 * cap at the number the tests hard-code.
 *
 * Stopping on an EMPTY page instead would be unconditionally correct, but it costs a needless round
 * trip on every scan, and `pagedRead.test.ts` deliberately pins "a short first page ends the scan".
 * So the dependency is kept and made EXPLICIT: `pagedRead.config.test.ts` reads `supabase/config.toml`
 * and FAILS THE BUILD if this constant ever exceeds the configured cap. A silent runtime truncation
 * becomes a loud CI failure — the same idiom `erpnext/submitClearanceTtl.test.ts` uses to pin a
 * constant against the migration that declares it.
 */
export const PAGE_SCAN_SIZE = 1000;

/** A Supabase query builder is lazy and takes the cancel signal through `abortSignal`. */
type Abortable<R> = PromiseLike<R> & { abortSignal?: (signal: AbortSignal) => PromiseLike<R> };

/**
 * Send one page request with the query's cancel signal (#3617). A cancelled read requests no further
 * page: it throws the abort before building the request, and an in-flight request gets the signal.
 */
function send<R>(make: () => PromiseLike<R>, signal?: AbortSignal): PromiseLike<R> {
  if (signal?.aborted) throw signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
  const req = make() as Abortable<R>;
  if (!signal) return req;
  const request = typeof req.abortSignal === 'function' ? req.abortSignal(signal) : req;
  // PostgREST can return an error object on cancellation. Check before the caller
  // maps that to an app error, including when the final page is short.
  return Promise.resolve(request).then(
    (response) => {
      signal.throwIfAborted();
      return response;
    },
    (error: unknown) => {
      signal.throwIfAborted();
      throw error;
    },
  );
}

export interface PagedReadError {
  message: string;
  code?: string;
}

export interface PageResult<T> {
  data: T[] | null;
  error: PagedReadError | null;
}

/**
 * OFFSET paging. Reads EVERY row by asking for successive inclusive `[from, to]` pages until a SHORT
 * page proves the end of the set. A page error THROWS (`AppError`, code preserved) rather than
 * resolving to a partial set: a partial answer a caller cannot distinguish from a complete one is
 * exactly the defect this module exists to remove.
 */
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  signal?: AbortSignal,
): Promise<T[]> {
  const out: T[] = [];
  // ⚑ The window advances by rows ACTUALLY RECEIVED, never by the requested page size. If the server
  // returns fewer rows than asked for (its own cap, a narrower window), advancing by the request size
  // would step OVER the rows it withheld — losing money mid-scan with no error to show for it.
  for (let from = 0; ; ) {
    const { data, error } = await send(() => page(from, from + PAGE_SCAN_SIZE - 1), signal);
    if (error) throw toAppError(error);
    const rows = data ?? [];
    for (const row of rows) out.push(row);
    if (rows.length < PAGE_SCAN_SIZE) break;
    from += rows.length;
  }
  return out;
}

/**
 * The row cap also cuts a NESTED list (`lines:progress_claim_lines(*)`), for each parent, without an error. This reads the
 * list of a parent again, page by page, only when it fills a page: a parent with a short list costs no extra request.
 */
export async function completeNestedLists<K extends string, C, P extends Record<K, C[]>>(
  parents: P[],
  key: K,
  page: (parent: P, from: number, to: number) => PromiseLike<PageResult<C>>,
): Promise<P[]> {
  return Promise.all(parents.map(async (parent) => ((parent[key]?.length ?? 0) < PAGE_SCAN_SIZE
    ? parent
    : { ...parent, [key]: await fetchAllPages<C>((from, to) => page(parent, from, to)) })));
}

/**
 * A function that answers one row for each id is cut at the same cap. The ids go in groups of one page, so every id gets its
 * answer. Up to one page of ids is one request, as before.
 */
export async function fetchAllByIds<R>(ids: readonly string[], read: (group: string[]) => PromiseLike<PageResult<R>>): Promise<R[]> {
  const groups = Array.from({ length: Math.ceil(ids.length / PAGE_SCAN_SIZE) }, (_, i) => ids.slice(i * PAGE_SCAN_SIZE, (i + 1) * PAGE_SCAN_SIZE));
  return (await mapBounded(groups, PARALLEL_PAGES, async (group) => {
    const { data, error } = await read(group);
    if (error) throw toAppError(error);
    return data ?? [];
  })).flat();
}

/** A page result that may also carry the set's exact total (PostgREST `count: 'exact'`). */
export interface CountedPageResult<T> extends PageResult<T> {
  count?: number | null;
}

/** At most this many page reads in flight at once (the browser's per-host limit on HTTP/1.1). */
const PARALLEL_PAGES = 6;

/**
 * `fetchAllPages` for a read-only LIST: the same set, without waiting page-after-page. The FIRST page
 * (`withCount` = true: the builder asks for `count: 'exact'`) returns the set's total, then every
 * remaining page is read together (bounded). A set that fits one page costs the one request it always
 * did. Same total-order requirement and same wobble caveat as `fetchAllPages`; NOT for money sums.
 *
 * If the total is missing, or a page comes back with a different row count than the total says (rows
 * deleted or capped by the server), it falls back to `fetchAllPages`, so a short answer is never
 * mistaken for the whole set. A row added during the read shows on the next refetch, as with paging.
 */
export async function fetchAllPagesParallel<T>(
  page: (from: number, to: number, withCount: boolean) => PromiseLike<CountedPageResult<T>>,
  signal?: AbortSignal,
): Promise<T[]> {
  const first = await send(() => page(0, PAGE_SCAN_SIZE - 1, true), signal);
  if (first.error) throw toAppError(first.error);
  const head = first.data ?? [];
  if (head.length < PAGE_SCAN_SIZE) return head;
  const total = first.count;
  const sequential = () => fetchAllPages<T>((from, to) => page(from, to, false), signal);
  if (typeof total !== 'number' || total < head.length) return sequential();
  const starts: number[] = [];
  for (let from = PAGE_SCAN_SIZE; from < total; from += PAGE_SCAN_SIZE) starts.push(from);
  const pages = await mapBounded(starts, PARALLEL_PAGES, async (from) => {
    const res = await send(() => page(from, from + PAGE_SCAN_SIZE - 1, false), signal);
    if (res.error) throw toAppError(res.error);
    return res.data ?? [];
  });
  const out = [...head];
  for (let i = 0; i < pages.length; i++) {
    const last = i === pages.length - 1;
    const want = last ? total - starts[i]! : PAGE_SCAN_SIZE;
    // ponytail: a page of the wrong size means the set moved under us; re-read it one page at a time.
    if (pages[i]!.length !== want) return sequential();
    for (const row of pages[i]!) out.push(row);
  }
  return out;
}

/**
 * KEYSET paging — the loop every MONEY SUM uses. The caller's `page` builder must apply
 * `.order('id', { ascending: true })`, `.gt('id', cursor)` when the cursor is non-null, and
 * `.limit(limit)`; it must also SELECT `id`, since the cursor is read back off the last row.
 *
 * A short page proves the end of the set. A page error THROWS, so a failed scan can never be mistaken
 * for a completed one and used to replace a good figure with a partial one.
 */
export async function fetchAllRowsByKeyset<T extends { id: string }>(
  page: (afterId: string | null, limit: number) => PromiseLike<PageResult<T>>,
  /** Called with each page as it arrives, before the next page is requested: lets a caller start work that
   *  needs only that page (a per-page follow-up read) while the next page loads. Must not throw. */
  onPage?: (rows: T[]) => void,
  signal?: AbortSignal,
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  for (;;) {
    const { data, error } = await send(() => page(cursor, PAGE_SCAN_SIZE), signal);
    if (error) throw toAppError(error);
    const rows = data ?? [];
    onPage?.(rows);
    for (const row of rows) out.push(row);
    if (rows.length < PAGE_SCAN_SIZE) break;
    cursor = String(rows[rows.length - 1]!.id);
  }
  return out;
}

/** A page that may also carry the server's row-count estimate (`Prefer: count=planned`). */
export interface CountedPageResult<T> extends PageResult<T> {
  count?: number | null;
}

/** Most boundary probes one scan sends: 8 probes cover 9,000 rows in three round trips; a longer list reads its tail by keyset. */
const MAX_RANGE_PROBES = 8;

/**
 * KEYSET paging in a fixed number of round trips instead of one per 1,000 rows (PERF-1129). On a phone every
 * sequential page costs a round trip plus a preflight, so five pages cost five of them.
 *
 *   1. Page 1, by keyset, with the server's planned row count.
 *   2. A full page 1 and a count of 2,000 or more: `floor(count / 1000) - 1` tiny probes, in parallel, each naming the id
 *      at row 1,999 / 2,999 / … — these are only the edges between ranges.
 *   3. Every range `(edge k, edge k+1]` plus the open tail after the last edge, in parallel. Each range is read by
 *      keyset like any other scan, and continues by keyset if concurrent inserts made it hold more than one page.
 *
 * The ranges are CONTIGUOUS and DISJOINT by id, so a concurrent write can neither duplicate nor skip a row inside
 * the scan — the property every money sum relies on. The count is only a hint: a low estimate leaves a longer
 * keyset tail (more round trips, same rows), a high one makes the last probes come back empty. A probe that is
 * not strictly after the previous edge (rows deleted between the parallel probes) ends the edge list there, and
 * the open tail covers the rest. `page`/`boundaryAt` must apply the SAME filters and `order('id')`.
 */
export async function fetchAllRowsByKeysetRanges<T extends { id: string }>(
  page: (afterId: string | null, limit: number, upToId: string | null, withCount: boolean) => PromiseLike<CountedPageResult<T>>,
  boundaryAt: (offset: number) => PromiseLike<PageResult<{ id: string }>>,
  onPage?: (rows: T[]) => void,
  signal?: AbortSignal,
  /** The most requests in flight at once; a wide row makes each page heavy for the server. */
  parallel = Infinity,
): Promise<T[]> {
  /** One range by keyset: after `from` (exclusive), up to `upTo` (inclusive, or open). */
  const readRange = async (from: string | null, upTo: string | null, first?: CountedPageResult<T>): Promise<T[]> => {
    const out: T[] = [];
    let cursor = from;
    let result = first;
    for (;;) {
      result ??= await send(() => page(cursor, PAGE_SCAN_SIZE, upTo, false), signal);
      if (result.error) throw toAppError(result.error);
      const rows = result.data ?? [];
      result = undefined;
      onPage?.(rows);
      for (const row of rows) out.push(row);
      if (rows.length < PAGE_SCAN_SIZE) return out;
      cursor = String(rows[rows.length - 1]!.id);
      if (upTo !== null && cursor >= upTo) return out;
    }
  };

  const first = await send(() => page(null, PAGE_SCAN_SIZE, null, true), signal);
  if (first.error) throw toAppError(first.error);
  const firstRows = first.data ?? [];
  const probes = Math.min(MAX_RANGE_PROBES, Math.floor((first.count ?? 0) / PAGE_SCAN_SIZE) - 1);
  if (firstRows.length < PAGE_SCAN_SIZE || probes < 1) return readRange(null, null, first);

  const edges: string[] = [String(firstRows[firstRows.length - 1]!.id)];
  const found = await mapBounded(Array.from({ length: probes }, (_, i) => (i + 2) * PAGE_SCAN_SIZE - 1), parallel, async (offset) => send(() => boundaryAt(offset), signal));
  for (const { data, error } of found) {
    if (error) throw toAppError(error);
    const id = data?.[0]?.id;
    if (id === undefined || String(id) <= edges[edges.length - 1]!) break;
    edges.push(String(id));
  }
  onPage?.(firstRows);
  const ranges = await mapBounded(edges.map((edge, i) => ({ edge, upTo: edges[i + 1] ?? null })), parallel, ({ edge, upTo }) => readRange(edge, upTo));
  return [...firstRows, ...ranges.flat()];
}

/**
 * Run an async job per item with BOUNDED concurrency (DAL01-006): at most `limit` jobs are in
 * flight at any moment, and each worker takes the next unconsumed item as soon as it finishes its
 * current one. Results come back in INPUT order (results[i] is job(items[i])), never completion
 * order, so callers stay deterministic. A job rejection rejects the whole call — callers that must
 * not surface a partial result get a thrown error, mirroring the paged loops above.
 */
export async function mapBounded<T, R>(
  items: readonly T[],
  limit: number,
  job: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await job(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * `mapBounded`, but EVERY item is attempted and each outcome is reported per item (results[i] is the
 * settled outcome of items[i], input order): a failing job never stops or hides the others. For bulk
 * writes that must report exactly which items failed, as a one-at-a-time try/catch loop would.
 */
export async function mapBoundedSettled<T, R>(
  items: readonly T[],
  limit: number,
  job: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  return mapBounded(items, limit, async (item): Promise<PromiseSettledResult<R>> => {
    try {
      return { status: 'fulfilled', value: await job(item) };
    } catch (reason) {
      return { status: 'rejected', reason };
    }
  });
}

/**
 * The rows of a list function that is read in ONE request. The server cuts such an answer at `db-max-rows` and does not say so, so an
 * answer of that size is refused: the screen shows an error, never a cut list or a cut count. Page the read instead when a real list can get this long.
 */
export function refuseCutList<T>(rows: readonly T[] | null): T[] {
  if ((rows?.length ?? 0) >= PAGE_SCAN_SIZE) throw new AppError(`This list has ${PAGE_SCAN_SIZE} rows or more, so it cannot be shown whole.`, 'list-too-long');
  return [...(rows ?? [])];
}
