/**
 * checks.ts — the three availability checks (#3306): frontend reachability, API health, and a
 * READ-ONLY synthetic journey. Each returns a CheckOutcome; a timeout or transport error is a
 * classified failure, never a crash.
 *
 * Read-only guarantee (AC-4): the journey's ONLY non-GET is the Supabase Auth password grant
 * (a session creation, not a business write). Every request after sign-in is a GET. There is no
 * POST/PATCH/PUT/DELETE call site anywhere in this module for business data.
 *
 * Privacy: outcomes carry status codes and stable error codes ONLY — never a URL, body text,
 * credential or record content.
 */
import type { ProbeConfig } from './env.ts';
import { journeyConfigured } from './env.ts';
import type { CheckOutcome } from './probeResult.ts';

export const REQUEST_DEADLINE_MS = 10_000;

/** Stable error codes (bounded, ≤64 chars, `[A-Z][A-Z0-9_]`). */
export const CODES = {
  TIMEOUT: 'TIMEOUT',
  NETWORK: 'NETWORK',
  MARKER_MISSING: 'MARKER_MISSING',
  SHAPE: 'SHAPE',
  AUTH_REJECTED: 'AUTH_REJECTED',
  AUTH_NO_TOKEN: 'AUTH_NO_TOKEN',
  READ_SHAPE: 'READ_SHAPE',
  NOT_CONFIGURED: 'NOT_CONFIGURED',
} as const;

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface HttpResult {
  res?: Response;
  /** Response body text when `readText` was requested and status matched (if constrained). */
  text?: string;
  /** 'timeout' => the deadline aborted headers or body read; 'network' => any other transport error. */
  err?: 'timeout' | 'network';
}

export interface FetchBoundedOptions {
  /** When true, read the response body as text under the same abort deadline. */
  readText?: boolean;
  /** When set alongside `readText`, only read the body if `res.status === expectedStatus`. */
  expectedStatus?: number;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
}

function abortError(): Error {
  const e = new Error('The operation was aborted');
  e.name = 'AbortError';
  return e;
}

function cancelBodyQuietly(res: Response | undefined): void {
  try {
    void res?.body?.cancel().catch(() => {});
  } catch {
    // Already locked or disturbed — ignore.
  }
}

/** Reads `res.text()` while honouring `signal` even if the underlying stream ignores it. */
function readTextBounded(res: Response, signal: AbortSignal): Promise<string> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<string>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    res.text().then(
      (text) => {
        signal.removeEventListener('abort', onAbort);
        resolve(text);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

/**
 * fetchBounded — one outbound request with a hard deadline via AbortController (portable:
 * same code path under workerd and node --test). The deadline stays armed across BOTH
 * response headers AND body read (`finally` clears the timer only after the body settles or
 * is cancelled). Never throws; a transport or body-read abort becomes a classified result.
 */
export async function fetchBounded(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  deadlineMs: number,
  opts: FetchBoundedOptions = {},
): Promise<HttpResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);
  let res: Response | undefined;
  try {
    res = await fetchImpl(url, { ...init, signal: controller.signal });
    const shouldRead =
      opts.readText === true &&
      (opts.expectedStatus === undefined || res.status === opts.expectedStatus);
    if (shouldRead) {
      const text = await readTextBounded(res, controller.signal);
      return { res, text };
    }
    // Release unread sockets promptly (Cloudflare Workers 6-connection limit).
    cancelBodyQuietly(res);
    return { res };
  } catch (err) {
    cancelBodyQuietly(res);
    const timedOut = controller.signal.aborted || isAbortError(err);
    return { err: timedOut ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

function outcome(
  check: CheckOutcome['check'],
  t0: number,
  now: () => number,
  extra: Partial<CheckOutcome> = {},
): CheckOutcome {
  return { check, ok: false, duration_ms: Math.max(0, now() - t0), ...extra };
}

const MARKER_WINDOW = 200_000; // search only the first 200 KB of HTML for the mount marker

/** Check 1 — the deployed SPA answers 200 and serves the app mount marker. */
export async function checkFrontend(
  cfg: ProbeConfig,
  fetchImpl: FetchLike,
  now: () => number = Date.now,
  deadlineMs = REQUEST_DEADLINE_MS,
): Promise<CheckOutcome> {
  const t0 = now();
  const { res, text, err } = await fetchBounded(
    fetchImpl,
    cfg.frontendUrl,
    { method: 'GET' },
    deadlineMs,
    { readText: true, expectedStatus: 200 },
  );
  if (err === 'timeout') return outcome('fe', t0, now, { error_code: CODES.TIMEOUT });
  if (err === 'network' || !res) return outcome('fe', t0, now, { error_code: CODES.NETWORK });
  if (res.status !== 200) return outcome('fe', t0, now, { status_code: res.status, error_code: `HTTP_${res.status}` });
  const html = (text ?? '').slice(0, MARKER_WINDOW);
  if (!html.includes(cfg.frontendMarker)) {
    return outcome('fe', t0, now, { status_code: res.status, error_code: CODES.MARKER_MISSING });
  }
  return outcome('fe', t0, now, { ok: true, status_code: res.status });
}

/** Check 2 — the edge `health` function is deployed and serving (runtime liveness + version). */
export async function checkApi(
  cfg: ProbeConfig,
  fetchImpl: FetchLike,
  now: () => number = Date.now,
  deadlineMs = REQUEST_DEADLINE_MS,
): Promise<CheckOutcome> {
  const t0 = now();
  const url = `${cfg.supabaseUrl}/functions/v1/health`;
  const { res, text, err } = await fetchBounded(
    fetchImpl,
    url,
    { method: 'GET' },
    deadlineMs,
    { readText: true, expectedStatus: 200 },
  );
  if (err === 'timeout') return outcome('api', t0, now, { error_code: CODES.TIMEOUT });
  if (err === 'network' || !res) return outcome('api', t0, now, { error_code: CODES.NETWORK });
  if (res.status !== 200) return outcome('api', t0, now, { status_code: res.status, error_code: `HTTP_${res.status}` });
  let body: { ok?: unknown; service?: unknown; version?: unknown } | null = null;
  try {
    body = JSON.parse(text ?? '') as typeof body;
  } catch {
    return outcome('api', t0, now, { status_code: res.status, error_code: CODES.SHAPE });
  }
  if (body?.ok !== true || body?.service !== 'pmo-edge') {
    return outcome('api', t0, now, { status_code: res.status, error_code: CODES.SHAPE });
  }
  const release = typeof body.version === 'string' ? body.version : undefined;
  return outcome('api', t0, now, { ok: true, status_code: res.status, ...(release ? { release } : {}) });
}

/**
 * Check 3 — the read-only synthetic journey: sign in as the least-privilege probe identity,
 * then read ONE page's worth of data (`GET /rest/v1/{journeyTable}?select=id&limit=1`; RLS
 * scopes it to the identity's org). No business write of any kind exists on this path.
 */
export async function runJourney(
  cfg: ProbeConfig,
  fetchImpl: FetchLike,
  now: () => number = Date.now,
  deadlineMs = REQUEST_DEADLINE_MS,
): Promise<CheckOutcome> {
  const t0 = now();
  if (!journeyConfigured(cfg)) {
    return outcome('journey', t0, now, { error_code: CODES.NOT_CONFIGURED });
  }

  // Session grant — the journey's only non-GET (creates a session; writes no business data).
  const authUrl = `${cfg.supabaseUrl}/auth/v1/token?grant_type=password`;
  const auth = await fetchBounded(
    fetchImpl,
    authUrl,
    {
      method: 'POST',
      headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cfg.probeEmail, password: cfg.probePassword }),
    },
    deadlineMs,
    { readText: true, expectedStatus: 200 },
  );
  if (auth.err === 'timeout') return outcome('journey', t0, now, { error_code: CODES.TIMEOUT });
  if (auth.err === 'network' || !auth.res) return outcome('journey', t0, now, { error_code: CODES.NETWORK });
  if (auth.res.status !== 200) {
    return outcome('journey', t0, now, { status_code: auth.res.status, error_code: CODES.AUTH_REJECTED });
  }
  let token: unknown;
  try {
    token = (JSON.parse(auth.text ?? '') as { access_token?: unknown })?.access_token;
  } catch {
    return outcome('journey', t0, now, { status_code: auth.res.status, error_code: CODES.SHAPE });
  }
  if (typeof token !== 'string' || token.length === 0) {
    return outcome('journey', t0, now, { status_code: auth.res.status, error_code: CODES.AUTH_NO_TOKEN });
  }

  // The data read — GET only, anonymous apikey + the probe's own JWT (RLS is the authority).
  const readUrl = `${cfg.supabaseUrl}/rest/v1/${cfg.journeyTable}?select=id&limit=1`;
  const read = await fetchBounded(
    fetchImpl,
    readUrl,
    {
      method: 'GET',
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}`, Accept: 'application/json' },
    },
    deadlineMs,
    { readText: true, expectedStatus: 200 },
  );
  if (read.err === 'timeout') return outcome('journey', t0, now, { error_code: CODES.TIMEOUT });
  if (read.err === 'network' || !read.res) return outcome('journey', t0, now, { error_code: CODES.NETWORK });
  if (read.res.status !== 200) {
    return outcome('journey', t0, now, { status_code: read.res.status, error_code: `HTTP_${read.res.status}` });
  }
  let rows: unknown;
  try {
    rows = JSON.parse(read.text ?? '');
  } catch {
    return outcome('journey', t0, now, { status_code: read.res.status, error_code: CODES.READ_SHAPE });
  }
  if (!Array.isArray(rows)) {
    return outcome('journey', t0, now, { status_code: read.res.status, error_code: CODES.READ_SHAPE });
  }
  return outcome('journey', t0, now, { ok: true, status_code: read.res.status });
}
