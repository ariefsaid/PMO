/**
 * Attribution for a slow or failed page open — which reads were still pending at the 15 s cap,
 * which were slowest, and why a read failed (network / auth / RLS-refused / server 5xx / timeout).
 *
 * Owner ask (1 Dec 2026): the existing `route_first_data` event told us an open was slow but not
 * WHICH read was slow, whether a read hung or failed, or the release. The event names a read by a
 * STABLE query-key name only — never an id, a record value, a URL or a person's name — so the
 * payload stays inside the analytics privacy rules (see `FORBIDDEN_PROPERTY_KEYS` and
 * client.currentUrlLeak.realSdk.test.ts).
 *
 * Kept out of the hook so the parsing/classification/summary logic is owned by unit tests at the
 * lowest layer (ADR-0010) instead of by a rendered page.
 */

/** Reads tracked per open. A pathological screen cannot grow the payload without bound. */
const MAX_TRACKED_READS = 120;
/** Every list property is truncated to this many characters (one bounded event). */
export const MAX_LIST_CHARS = 320;
const MAX_TOP_SLOW = 5;
const MAX_NAMES = 6;

/**
 * A query-key head that is safe to publish: a lowercase token, no digits-only strings, no uuids,
 * no emails, no spaces. `['work-order-lines', orgId, projectId]` → `work-order-lines`;
 * `['550e8400-e29b-…']` (a raw id as the key) → null.
 */
const SAFE_QUERY_NAME = /^[a-z][a-z0-9_-]{0,47}$/;
/**
 * Any UUID shape (dashed, underscored, or compact 32-hex) is rejected explicitly: a hex-leading
 * UUID like `d0000000-0000-0000-0000-000000000001` otherwise passes `SAFE_QUERY_NAME`.
 */
const UUID_SHAPE = /^(?:[0-9a-f]{8}[_-][0-9a-f]{4}[_-][0-9a-f]{4}[_-][0-9a-f]{4}[_-][0-9a-f]{12}|[0-9a-f]{32})$/i;

/**
 * Second key segments that name a KIND of read rather than a record — the only ones worth
 * publishing (`['integrations','bindings',orgId]` → `integrations.bindings`). An allowlist, not
 * "any safe token": `['projects','org-1']` looks safe by regex but can carry a real org slug.
 */
const KEY_QUALIFIERS = new Set([
  'all', 'bindings', 'count', 'detail', 'health', 'list', 'options', 'rows', 'setup', 'summary',
]);

export type ReadOutcome = 'ok' | 'error' | 'cancelled' | 'pending';

export type ReadErrorClass = 'network' | 'auth' | 'rls' | 'server' | 'timeout' | 'unknown';

/** A stable, publishable name for a react-query key, or null when no safe name can be derived. */
export function queryName(queryKey: unknown): string | null {
  if (!Array.isArray(queryKey) || queryKey.length === 0) return null;
  const head = queryKey[0];
  if (typeof head !== 'string') return null;
  const name = head.trim().toLowerCase();
  if (UUID_SHAPE.test(name) || !SAFE_QUERY_NAME.test(name)) return null;
  const qualifier = queryKey[1];
  if (typeof qualifier === 'string') {
    const second = qualifier.trim().toLowerCase();
    if (KEY_QUALIFIERS.has(second)) return `${name}.${second}`.slice(0, 64);
  }
  return name;
}

// Checked first: HTTP 504 Gateway Timeout matches TIMEOUT_SHAPE and intentionally classifies as `timeout`.
const TIMEOUT_SHAPE = /timeout|timed out|time out/i;
const AUTH_MESSAGE = /jwt|token (?:has )?expired|invalid claim|not authenticated|no api key|unauthori[sz]ed/i;
const RLS_MESSAGE = /permission denied|insufficient[ _]privilege|row-level security|row level security|violates row-level/i;
const SERVER_MESSAGE = /database error|internal server error|bad gateway|service unavailable/i;
const NETWORK_MESSAGE = /failed to fetch|fetch failed|networkerror|network request failed|network error|load failed|err_internet|offline/i;

/**
 * One class per failed read, decided from the SHAPE the error actually carries (Supabase's
 * PostgrestError: `code` / `message` / `status`; an AbortError: `name`), so "hung" and "failed"
 * are told apart: a read still fetching at the cap is `pending`, never a guess at an error.
 */
export function classifyReadError(error: unknown): ReadErrorClass {
  if (error === null || error === undefined) return 'unknown';
  const shaped = error as {
    name?: unknown; message?: unknown; code?: unknown; status?: unknown; cause?: unknown;
  };
  const name = typeof shaped.name === 'string' ? shaped.name : '';
  const message = typeof shaped.message === 'string'
    ? shaped.message
    : typeof error === 'string' ? error : '';
  const code = typeof shaped.code === 'string' ? shaped.code : '';
  const status = typeof shaped.status === 'number' ? shaped.status : undefined;

  if (name === 'AbortError' || name === 'TimeoutError' || TIMEOUT_SHAPE.test(message)) return 'timeout';
  if (status === 401 || code === 'PGRST301' || AUTH_MESSAGE.test(message)) return 'auth';
  if (status === 403 || code === '42501' || RLS_MESSAGE.test(message)) return 'rls';
  if ((status !== undefined && status >= 500) || /^PGRST5/.test(code) || SERVER_MESSAGE.test(message)) return 'server';
  if (NETWORK_MESSAGE.test(message)) return 'network';
  // A raw fetch rejection: `TypeError: fetch failed` / `TypeError: Load failed` (browser).
  if (name === 'TypeError' && typeof shaped.cause !== 'undefined') return 'network';
  return 'unknown';
}

/** The slice of a react-query cache entry this tracker reads (structural, so tests need no client). */
export interface ObservedQuery {
  queryKey: readonly unknown[];
  fetchStatus: 'fetching' | 'paused' | 'idle';
  status: 'pending' | 'error' | 'success';
  error?: unknown;
}

interface ReadRecord {
  name: string;
  attempts: number;
  startedAt: number;
  endedAt: number | null;
  fetching: boolean;
  outcome: ReadOutcome;
  errorClass: ReadErrorClass | null;
}

export interface OpenReadSummary {
  reads_started: number;
  reads_in_flight: number;
  slowest_read_ms: number;
  slow_reads: string;
  pending_reads: string;
  failed_reads: string;
}

/** Join bounded, comma-separated entries; cut at an entry boundary so no name is ever truncated. */
function bounded(entries: string[]): string {
  let out = '';
  for (const entry of entries) {
    const next = out ? `${out},${entry}` : entry;
    if (next.length > MAX_LIST_CHARS) break;
    out = next;
  }
  return out;
}

/**
 * Tracks every read that starts (or is already in flight) during one page open, by query hash.
 * One instance per navigation — the hook owns the lifetime and the timestamps, the tracker owns
 * the bookkeeping and the bounded summary.
 */
export class OpenReadTracker {
  private readonly reads = new Map<string, ReadRecord>();

  /** Record a read that was already in flight when the open began (it is part of this open). */
  seed(hash: string, query: ObservedQuery, now: number): void {
    if (query.fetchStatus === 'idle') return;
    this.observe(hash, query, now);
  }

  /** A cache update: a read started, finished, failed, or was removed mid-flight. */
  observe(hash: string, query: ObservedQuery, now: number): void {
    let read = this.reads.get(hash);
    // `paused` (the browser went offline, react-query parks the fetch) is NOT finished: it is
    // exactly the "nothing is happening and the page never settles" case the cap must attribute.
    const active = query.fetchStatus !== 'idle';
    if (!read) {
      // An idle update for a query this open never fetched (a cached screen, a background
      // invalidate of a closed page) is not part of this open's wait.
      if (!active) return;
      if (this.reads.size >= MAX_TRACKED_READS) return;
      const name = queryName(query.queryKey) ?? 'unnamed';
      read = {
        name,
        attempts: 0,
        startedAt: now,
        endedAt: null,
        fetching: false,
        outcome: 'pending',
        errorClass: null,
      };
      this.reads.set(hash, read);
    }
    if (active) {
      if (!read.fetching) {
        read.attempts += 1;
        read.fetching = true;
        read.endedAt = null;
        // A retry keeps the ORIGINAL start so its duration is the user's real wait.
        if (read.attempts === 1) read.startedAt = now;
      }
      return;
    }
    if (!read.fetching) return;
    read.fetching = false;
    read.endedAt = now;
    if (query.status === 'error') {
      read.outcome = 'error';
      read.errorClass = classifyReadError(query.error);
    } else if (query.status === 'success') {
      read.outcome = 'ok';
      read.errorClass = null;
    } else {
      // Cancelled by an unmount/navigation: neither a success nor a failure.
      read.outcome = 'cancelled';
      read.errorClass = null;
    }
  }

  /** A cache `removed` event: the query went away mid-flight. */
  removed(hash: string, now: number): void {
    const read = this.reads.get(hash);
    if (!read || !read.fetching) return;
    read.fetching = false;
    read.endedAt = now;
    read.outcome = 'cancelled';
    read.errorClass = null;
  }

  summary(now: number): OpenReadSummary {
    const rows = [...this.reads.values()].map((read) => ({
      ...read,
      duration: Math.max(0, Math.round((read.fetching ? now : (read.endedAt ?? now)) - read.startedAt)),
      outcome: (read.fetching ? 'pending' : read.outcome) as ReadOutcome,
    }));
    const started = rows.reduce((total, row) => total + row.attempts, 0);
    const inFlight = rows.filter((row) => row.fetching);
    const byDuration = [...rows].sort((a, b) => b.duration - a.duration);

    return {
      reads_started: started,
      reads_in_flight: inFlight.length,
      slowest_read_ms: byDuration[0]?.duration ?? 0,
      slow_reads: bounded(
        byDuration.slice(0, MAX_TOP_SLOW).map((row) => `${row.name}:${row.duration}:${row.outcome}`),
      ),
      pending_reads: bounded(inFlight
        .sort((a, b) => b.duration - a.duration)
        .slice(0, MAX_NAMES)
        .map((row) => `${row.name}:${row.duration}`)),
      failed_reads: bounded(rows
        .filter((row) => row.outcome === 'error')
        .sort((a, b) => b.duration - a.duration)
        .slice(0, MAX_NAMES)
        .map((row) => `${row.name}:${row.errorClass ?? 'unknown'}`)),
    };
  }
}

const NETWORK_TYPES = new Set(['slow-2g', '2g', '3g', '4g']);

/** The only parts of a window this reads (structural, so a test needs no real browser). */
export interface OpenEnvironmentWindow {
  document?: { visibilityState?: string };
  navigator?: unknown;
}

/**
 * The open's ambient context: was the tab hidden (a background open is slow for a reason that is
 * nobody's defect), and the browser's own effective network class when it gives one. Both are
 * fixed vocabularies — never a free-form browser string.
 */
export function readOpenEnvironment(
  win: OpenEnvironmentWindow | undefined = typeof window === 'undefined' ? undefined : window,
): {
  tab_hidden: boolean;
  network?: string;
} {
  const attached = typeof win?.document?.visibilityState === 'string' && win.document.visibilityState !== 'visible';
  const connection = (win?.navigator as { connection?: { effectiveType?: unknown } } | undefined)?.connection;
  const type = typeof connection?.effectiveType === 'string' ? connection.effectiveType.trim().toLowerCase() : '';
  return NETWORK_TYPES.has(type) ? { tab_hidden: attached, network: type } : { tab_hidden: attached };
}
