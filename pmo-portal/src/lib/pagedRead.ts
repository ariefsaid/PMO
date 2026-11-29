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
import { AppError } from './appError.ts';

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
): Promise<T[]> {
  const out: T[] = [];
  // ⚑ The window advances by rows ACTUALLY RECEIVED, never by the requested page size. If the server
  // returns fewer rows than asked for (its own cap, a narrower window), advancing by the request size
  // would step OVER the rows it withheld — losing money mid-scan with no error to show for it.
  for (let from = 0; ; ) {
    const { data, error } = await page(from, from + PAGE_SCAN_SIZE - 1);
    if (error) throw new AppError(error.message, error.code);
    const rows = data ?? [];
    for (const row of rows) out.push(row);
    if (rows.length < PAGE_SCAN_SIZE) break;
    from += rows.length;
  }
  return out;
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
): Promise<T[]> {
  const first = await page(0, PAGE_SCAN_SIZE - 1, true);
  if (first.error) throw new AppError(first.error.message, first.error.code);
  const head = first.data ?? [];
  if (head.length < PAGE_SCAN_SIZE) return head;
  const total = first.count;
  const sequential = () => fetchAllPages<T>((from, to) => page(from, to, false));
  if (typeof total !== 'number' || total < head.length) return sequential();
  const starts: number[] = [];
  for (let from = PAGE_SCAN_SIZE; from < total; from += PAGE_SCAN_SIZE) starts.push(from);
  const pages = await mapBounded(starts, PARALLEL_PAGES, async (from) => {
    const res = await page(from, from + PAGE_SCAN_SIZE - 1, false);
    if (res.error) throw new AppError(res.error.message, res.error.code);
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
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  for (;;) {
    const { data, error } = await page(cursor, PAGE_SCAN_SIZE);
    if (error) throw new AppError(error.message, error.code);
    const rows = data ?? [];
    for (const row of rows) out.push(row);
    if (rows.length < PAGE_SCAN_SIZE) break;
    cursor = String(rows[rows.length - 1]!.id);
  }
  return out;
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
