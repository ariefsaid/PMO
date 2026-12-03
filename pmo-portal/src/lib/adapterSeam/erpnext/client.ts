/**
 * Injected-fetch Frappe/ERPNext v1 stock-REST HTTP wrapper (FR-ENA-013, AC-ENA-011). The ONLY place
 * ERPNext auth/URL/error-taxonomy vocabulary lives — confined to erpnext/**. Every test injects
 * `fetchImpl`; no real bench is ever required to exercise this module.
 *
 * Classification (R9 §6.7 + docs/spikes/2026-07-11-erpnext-pe-mandatory-fields.md): parse `exc_type`
 * first, then `_server_messages` (a JSON-encoded array of JSON-encoded `{message}` objects) for
 * display. 4xx (incl. 404 DoesNotExistError) -> `commit-rejected`; a raw `500` whose body carries
 * `TypeError` (the R9 empty-`items` crash) -> a DISTINCT non-retryable `commit-rejected` bucket
 * (FR-ENA-042 — never blind-retried); 429/other 5xx -> retried with backoff (honoring `Retry-After`)
 * UNLESS the request is a non-idempotent `POST` (FR-ENA-042's no-blind-retry guard: a POST gets
 * exactly one attempt — a create's ERP-side effect may already have landed, so only the guarded
 * recovery algorithm above this module may safely re-issue it, never this client).
 */
import { AdapterError } from '../contract.ts';
import { AppError } from '../../appError.ts';

/** A classified ERPNext HTTP failure — carries the raw status + a `retryable` flag so callers (the
 *  outbox recovery algorithm) can distinguish the R9 500-TypeError bucket from an ordinary rejection. */
export class ErpError extends AdapterError {
  readonly status: number;
  readonly retryable: boolean;
  errorType?: string;
  /**
   * Narrowed deliberately: an ERP/transport answer is always one of these three. `erp-company-unset` is a
   * refusal of the ORG'S OWN SETTING raised by a body guard, never by a request (`contract.ts`).
   */
  override readonly code: 'commit-rejected' | 'external-unreachable' | 'destination_not_permitted';
  constructor(status: number, code: 'commit-rejected' | 'external-unreachable' | 'destination_not_permitted', message: string, retryable = true) {
    super(code, message);
    this.name = 'ErpError';
    this.code = code; // assigned here, not `declare`d: Playwright's Babel loader rejects `declare` fields
    this.status = status;
    this.retryable = retryable;
  }
}

function safeErpErrorType(type: string | undefined): string | undefined {
  return type && ['TypeError', 'ValidationError', 'MandatoryError', 'PermissionError', 'DoesNotExistError', 'LinkValidationError', 'TimestampMismatchError', 'SyntheticFailure'].includes(type) ? type : undefined;
}

/** A modest per-org token bucket (FR-ENA-014 — "Frappe rate-limiting is off by default"; this is a
 *  courtesy budget sized for worker-pool concurrency, not a hard quota). Optional — omitted in tests
 *  and any caller that doesn't need it (a true no-op, byte-for-byte). */
export interface ErpRateLimiter {
  acquire(): Promise<void>;
}

export interface ErpClientDeps {
  /** The injected fetch implementation (mocked in every test — NFR-ENA-CONTRACT-001). */
  fetchImpl: typeof fetch;
  /** `Authorization: token <apiKey>:<apiSecret>` (FR-ENA-013). Resolved from `secret_ref` at the
   *  edge-fn boundary only — never read from env/DB here (NFR-ENA-SEC-002). */
  apiKey: string;
  apiSecret: string;
  /** Per-org `external_org_bindings.site_url` — no default (unlike ClickUp's single global API). */
  baseUrl: string;
  /** Bounded retry budget for a retryable (429/5xx) response on an IDEMPOTENT request (default 3);
   *  a non-idempotent POST always gets exactly one attempt regardless of this budget. */
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Awaited once before every attempt (create + each retry) when present — the per-org factory
   *  (2.13) shares ONE instance across a request so the budget is real, not per-call. */
  rateLimiter?: ErpRateLimiter;
  /** Per-ATTEMPT request deadline in ms (default `ERP_REQUEST_TIMEOUT_MS`). Bounds how long a single
   *  ERP request may hang before it is aborted — see `ERP_REQUEST_TIMEOUT_MS` for WHY the default is
   *  tied to the outbox quarantine window. Overridden only by tests (a few ms) and callers with a
   *  tighter budget; a value ≥ the quarantine window would re-open the double-commit race. */
  timeoutMs?: number;
  /**
   * Luna round-5 BLOCK 10 — the ABSOLUTE instant (ms, `Date.now()` domain) past which a NON-IDEMPOTENT
   * `POST` must be REFUSED. Armed per command by the money dispatch's claim (see
   * `AdapterCommand.commitDeadlineAtMs`) and applied here because `erpnextRequest` is the ONE
   * chokepoint every ERPNext create passes through — so no doctype, verb or future adapter path can
   * forget the check. Absent ⇒ unbounded (every read path, P0/P1, and any non-claimed commit).
   */
  commitDeadlineAtMs?: number;
  /** Range Budget's staged workflow also fences cancellation, distribution PUT and RPC submit at the
   *  write site. Other ERP commands retain the historical POST-only deadline. */
  rangeWriteDeadlineAtMs?: number;
  /** Injectable clock (ms) for the commit-deadline check. Defaults to `Date.now`; tests drive it. */
  now?: () => number;
  /** #2149: false once the caller has no time left to start a write (the sweep's invocation budget). An adapter that
   *  records a durable "write started" stage before its create asks this first, so a write that will be refused unsent
   *  never leaves that stage behind. Absent ⇒ always true (every foreground path). */
  writeMayStart?: () => boolean;
}

/**
 * The outbox quarantine reclaim window (ADR-0058 §2 F1 / migration 0096 `quarantine_committing`'s
 * `p_window default interval '5 minutes'`): a stale `committing` row becomes reconcilable — and, for
 * an IMMUTABLE-anchor kind, REISSUABLE — at `claimed_at + 5 minutes`. Mirrored here as a constant so
 * the request deadline below can be reasoned about (and asserted) against it.
 */
export const ERP_QUARANTINE_WINDOW_MS = 5 * 60_000;

/**
 * The default per-attempt ERP request deadline. This bounds how long the client waits; the abort signal
 * does not establish that remote processing ended. The durable outbox and each operation's recovery
 * path determine whether an exact readback can settle the result or whether the command remains held.
 */
export const ERP_REQUEST_TIMEOUT_MS = 120_000;

/**
 * The per-attempt deadline for a RECOVERY-PROBE request (money-safety audit BLOCK 1).
 *
 * The probe is the first thing a claim winner does, and it is a `GET` — so under the DEFAULT budget it
 * retries (`maxRetries` 3) at 120 s per attempt: ~483 s worst case, LONGER than the entire 300 s
 * quarantine window. That let a claimant finish probing only after its row had been quarantined,
 * reclaimed and reissued, and then still `POST` — two ERP money documents. `dispatch.ts`'s claim
 * budget refuses that POST, but the probe must ALSO be prevented from silently eating the whole
 * window: an answer that cannot arrive inside the claim budget is not an answer, it is an outage, and
 * must surface as `external-unreachable` promptly so the reconciler takes over.
 *
 * 20 s is generous for a single indexed Frappe list query (the live bench measured sub-second) and
 * comfortably inside `MONEY_COMMIT_CLAIM_BUDGET_MS`.
 */
export const ERP_PROBE_TIMEOUT_MS = 20_000;

/**
 * The maximum `Retry-After` this client will honor (money-safety audit SHOULD-FIX).
 *
 * `Retry-After` is server-controlled and was honored VERBATIM — a `Retry-After: 300` therefore parked a
 * request for the entire quarantine window. That matters because the claim budget
 * (`MONEY_COMMIT_CLAIM_BUDGET_MS`, dispatch.ts) is checked ONCE, before `adapter.commit`, while a
 * commit can issue SEVERAL ERP calls: the amend path is `cancel (PUT)` → `create (POST)`, so a long
 * honored sleep inside the cancel pushes the non-idempotent POST far outside the window this claimant
 * was admitted for — precisely the state the budget exists to refuse.
 *
 * Capping the honored value keeps the courtesy behavior (a real rate-limit hint is respected) while
 * bounding it well inside the claim budget. A retry that a genuinely overloaded ERP wanted delayed
 * longer simply exhausts the retry budget and surfaces `external-unreachable`, which the outbox
 * recovery path already handles safely.
 */
export const ERP_RETRY_AFTER_CAP_MS = 15_000;

/** The retry budget an IDEMPOTENT request gets when the caller does not override `maxRetries`. Named
 *  (rather than inlined at the `??`) because the worst-case in-flight budget below is DERIVED from it —
 *  a silent change here must move that budget, and the SoD clearance TTL with it. */
export const ERP_DEFAULT_MAX_RETRIES = 3;

/**
 * The default cap on ONE ERP response body (#918), modeled on invoicePdf.ts's PDF cap (#912).
 *
 * 5 MiB sits far above every legitimate response the shared client is issued for — single-doc
 * GET/POST/PUT, the ≤500-row list pages of ledgerFetch/sweepCursor, item/tax-row catalog pages of
 * 200, and the onboarding party pull — while bounding a runaway or hostile bench response so no
 * caller can be made to buffer an unbounded payload. The invoice-PDF fetcher keeps its own separate
 * 10 MiB cap (it issues its own fetch, not this client).
 */
export const ERP_RESPONSE_MAX_BYTES = 5 * 1024 * 1024;

/**
 * The worst-case wall-clock ONE idempotent ERP request can occupy: every attempt may burn its full
 * per-attempt deadline, and every retry may wait the full capped `Retry-After`.
 *
 * (A non-idempotent `POST` is exempt — it gets exactly one attempt, FR-ENA-042.)
 */
export const ERP_IDEMPOTENT_REQUEST_MAX_MS =
  (ERP_DEFAULT_MAX_RETRIES + 1) * ERP_REQUEST_TIMEOUT_MS + ERP_DEFAULT_MAX_RETRIES * ERP_RETRY_AFTER_CAP_MS;

/**
 * How many full-budget ERP requests ONE submit dispatch can issue: the outbox recovery probe, the
 * `PUT {docstatus:1}` submit, and the mandatory post-submit re-fetch (`adapter.ts` `commitTransition`,
 * `verb:'submit'`). The probe actually runs on the tighter `ERP_PROBE_TIMEOUT_MS` single-attempt budget,
 * so counting it as a full one is deliberately conservative.
 */
export const ERP_SUBMIT_MAX_ERP_REQUESTS = 3;

/**
 * The LONGEST a Sales Invoice submit can still be in flight — i.e. the longest a body rewrite must stay
 * refused after the submit was authorized (round-7 cross-family audit, B1a).
 *
 * The SoD submit clearance (`sales_invoice_submit_authorizations`) is what refuses a concurrent body
 * rewrite, and migration 0113 gave it a hand-picked 5-minute TTL — SHORTER than this. The clearance
 * therefore lapsed while the submit was still running, and the approver could then claim authorship,
 * rewrite the amount, and have the in-flight submit commit their own numbers under their own earlier
 * approval. The clearance TTL is now derived from this value, and `submitClearanceTtl.test.ts` asserts
 * the migration honours it so the two cannot drift apart.
 */
export const ERP_SUBMIT_MAX_IN_FLIGHT_MS = ERP_SUBMIT_MAX_ERP_REQUESTS * ERP_IDEMPOTENT_REQUEST_MAX_MS;

/**
 * Applies the recovery-probe budget to a client: exactly ONE attempt (no retry into the claim budget)
 * with the tighter `ERP_PROBE_TIMEOUT_MS` deadline. Returns a COPY — the caller's own client (which a
 * sweep also uses for its doctype polling, where the normal retry budget is correct) is untouched.
 */
export function withProbeBudget(deps: ErpClientDeps): ErpClientDeps {
  return { ...deps, maxRetries: 0, timeoutMs: ERP_PROBE_TIMEOUT_MS };
}

/**
 * Applies a claim's ABSOLUTE commit deadline to a client (Luna round-5 BLOCK 10): past `deadlineAtMs`
 * this client refuses to issue a non-idempotent `POST`. Returns a COPY — the caller's own client
 * (shared with reads and with other commands) is untouched.
 */
export function withCommitDeadline(deps: ErpClientDeps, deadlineAtMs: number): ErpClientDeps {
  return { ...deps, commitDeadlineAtMs: deadlineAtMs };
}

export function withRangeWriteDeadline(deps: ErpClientDeps, deadlineAtMs: number): ErpClientDeps {
  // Whole-project Budget writes have a durable operation stage and a recovery readback. A timed-out
  // PUT/cancel must return to that state machine before another write is attempted; replaying an
  // idempotent request here could overwrite a concurrent ERP edit before its modified-stamp CAS runs.
  return { ...deps, rangeWriteDeadlineAtMs: deadlineAtMs, maxRetries: 0 };
}

/**
 * Escapes the SQL `LIKE` metacharacters (`%`, `_`) and the escape character itself (`\`) so a value
 * interpolated into a `LIKE` pattern can only ever match ITSELF, literally (Luna BLOCK 1).
 *
 * The recovery probe (ADR-0058 §3) filters the anchor field by the CALLER-SUPPLIED idempotency key.
 * Unescaped, a key carrying `%`/`_` becomes a wildcard pattern and the recovery path can adopt — then
 * submit or cancel — a DIFFERENT org member's money document. Backslash is the default `LIKE` escape
 * character in both MariaDB (Frappe's usual backend) and Postgres, and the key travels as a bound
 * parameter, so the escaped value reaches the pattern verbatim.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export interface ErpRequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Full path incl. leading slash, already doctype/name-encoded by the doctypePath() helper below. */
  path: string;
  body?: unknown;
  /** Per-call response-body cap in bytes (#918), defaulting to `ERP_RESPONSE_MAX_BYTES` (5 MiB).
   *  Most endpoints are single-doc or paginated (≤500 rows/request) and never need this; the callers
   *  whose endpoint is unbounded by pagination — onboarding's party pull (`limit_page_length=0`,
   *  all of an org's suppliers + customers → `ERP_PARTY_PULL_MAX_BYTES`, onboarding.ts) and the
   *  unpaged AR/AP ageing report RPC (one row per voucher → `AGING_REPORT_MAX_BYTES`,
   *  agingSnapshot.ts) — raise it to their own named ceilings. */
  maxResponseBytes?: number;
  /** Preserve raw numeric lexemes for GL debit/credit, avoiding JSON Number precision loss. */
  responseNumbers?: 'ledger_decimal_text' | 'financial_decimal_text';
  /** Static errors and cancellation fencing for bounded internal diagnostic reads. */
  safeDiagnostic?: boolean;
  signal?: AbortSignal;
  deadlineAtMs?: number;
}

/** Lossless financial response: parsed lexical values plus the exact capped UTF-8 response text. */
export interface FinancialDecimalTextResponse {
  body: unknown;
  rawText: string;
}

/** True only for the wrapper returned by the opt-in financial response mode. */
export function isFinancialDecimalTextResponse(value: unknown): value is FinancialDecimalTextResponse {
  return value !== null && typeof value === 'object' &&
    typeof (value as { rawText?: unknown }).rawText === 'string' &&
    Object.prototype.hasOwnProperty.call(value, 'body');
}

interface ParsedFrappeError {
  excType?: string;
  message?: string;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Parses a Frappe error body: `exc_type` first, then `_server_messages` (JSON-in-JSON) for a
 *  human message, falling back to `exception`/`message` (R9 §6.7). Never throws on a malformed body. */
function parseFrappeErrorBody(body: unknown): ParsedFrappeError {
  if (!body || typeof body !== 'object') return {};
  const b = body as Record<string, unknown>;
  const excType = typeof b.exc_type === 'string' ? b.exc_type : undefined;
  let message: string | undefined;
  if (typeof b._server_messages === 'string') {
    try {
      const outer = JSON.parse(b._server_messages) as unknown[];
      const first = outer[0];
      const inner = typeof first === 'string' ? (JSON.parse(first) as { message?: string }) : (first as { message?: string } | undefined);
      message = inner?.message;
    } catch {
      // malformed _server_messages — fall through to the other fields below.
    }
  }
  if (!message && typeof b.exception === 'string') message = b.exception;
  if (!message && typeof b.message === 'string') message = b.message;
  return { excType, message };
}

/** The R9 empty-`items` crash bucket: a raw `500` whose classification carries `TypeError`, either
 *  as `exc_type` or as the leading token of the traceback message (FR-ENA-013/042). */
function isTypeErrorBucket(parsed: ParsedFrappeError): boolean {
  return parsed.excType === 'TypeError' || Boolean(parsed.message?.startsWith('TypeError'));
}

/** How long to wait before the next attempt: the server's `Retry-After` hint, CAPPED at
 *  `ERP_RETRY_AFTER_CAP_MS` (see that constant), else the linear backoff. A non-numeric header (the
 *  HTTP-date form) is ignored rather than coerced to `NaN` — which previously made `sleep(NaN)` return
 *  immediately, silently turning the backoff off exactly when the server asked for it. */
function retryDelayMs(retryAfterHeader: string | null, attempt: number): number {
  const linear = 500 * attempt;
  if (!retryAfterHeader) return linear;
  const seconds = Number(retryAfterHeader);
  if (!Number.isFinite(seconds) || seconds < 0) return linear;
  return Math.min(seconds * 1000, ERP_RETRY_AFTER_CAP_MS);
}

/** Internal signal: a response body passed the byte cap (#918). Converted at the single catch site of
 *  `erpnextRequest` into the client's existing `external-unreachable` classification — never allowed to
 *  escape as a raw error. */
class BodyTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`ERPNext response body exceeded the ${maxBytes}-byte cap`);
    this.name = 'BodyTooLargeError';
  }
}

/** Reads a response body as a STREAM with a hard byte cap (#918, modeled on invoicePdf.ts #912): the
 *  read is refused the moment the bytes pass `maxBytes` — declared up front (Content-Length, refused
 *  before a single byte is pulled) or seen while streaming (the reader is cancelled mid-stream, never
 *  buffering past the cap). Returns the decoded text, or null for an empty/absent body (the exact
 *  contract the previous `res.text()`-based parse had). */
async function readBodyText(res: Response, maxBytes: number): Promise<string | null> {
  if (res.status === 204) return null;
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    void res.body?.cancel().catch(() => undefined);
    throw new BodyTooLargeError(maxBytes);
  }
  if (!res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new BodyTooLargeError(maxBytes);
      }
      chunks.push(value);
    }
  } finally {
    // #918 fix-round: every exit from the read loop — cap refusal (cancel), a deadline abort
    // mid-body (read rejects), or success — releases the reader. `cancel()` closes the stream but
    // does NOT unlock it, and a rejected read leaves the lock held forever, pinning the response
    // stream (and with it the connection the pool lent it) against reuse. `releaseLock()` is a safe
    // no-op on an already-detached reader; the guard keeps an exotic runtime's throw from masking
    // the original outcome.
    try {
      reader.releaseLock();
    } catch {
      // already released — nothing to do.
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(bytes);
  return text || null;
}

/** Parses a capped response body as JSON: null on an empty body or malformed JSON (semantics
 *  unchanged); only the byte cap can reject the read itself. */
async function safeParseBody(res: Response, maxBytes: number, responseNumbers?: ErpRequestOptions['responseNumbers']): Promise<unknown> {
  const text = await readBodyText(res, maxBytes);
  if (!text) {
    return responseNumbers === 'financial_decimal_text' && res.status < 400 ? { body: null, rawText: '' } : null;
  }
  try {
    if (responseNumbers === 'ledger_decimal_text') {
      return JSON.parse(text, (key, value, context?: { source?: string }) => {
        if ((key === 'debit' || key === 'credit') && typeof value === 'number') {
          if (!context?.source) throw new Error('runtime cannot preserve raw ledger decimal tokens');
          return context.source;
        }
        return value;
      });
    }
    if (responseNumbers === 'financial_decimal_text') {
      const body = JSON.parse(text, (_key, value, context?: { source?: string }) => {
        if (typeof value === 'number') {
          if (!context?.source) throw new Error('runtime cannot preserve raw financial numeric tokens');
          return context.source;
        }
        return value;
      });
      // Error bodies stay ordinary Frappe envelopes so the existing classifier can inspect them.
      return res.status < 400 ? { body, rawText: text } : body;
    }
    return JSON.parse(text);
  } catch {
    return responseNumbers === 'financial_decimal_text' && res.status < 400 ? { body: null, rawText: text } : null;
  }
}

function supportsJsonNumberSource(): boolean {
  try {
    const parsed = JSON.parse('{"value":-0.0}', (_key, value, context?: { source?: string }) =>
      context?.source === '-0.0' ? context.source : value) as { value?: unknown };
    return parsed.value === '-0.0';
  } catch {
    return false;
  }
}

function validateFinancialReportPath(opts: ErpRequestOptions): void {
  if (opts.method !== 'GET' || opts.body !== undefined) throw new AppError('Only GET is allowed for statement reports', 'config-rejected');
  let url: URL;
  try { url = new URL(opts.path, 'https://statement.invalid'); } catch { throw new AppError('Invalid statement report request', 'config-rejected'); }
  if (url.pathname !== '/api/method/frappe.desk.query_report.run' || !opts.path.startsWith(`${url.pathname}?`)) {
    throw new AppError('Invalid statement report request', 'config-rejected');
  }
  const entries = [...url.searchParams.keys()];
  if (opts.maxResponseBytes !== undefined && (!Number.isSafeInteger(opts.maxResponseBytes) || opts.maxResponseBytes <= 0 || opts.maxResponseBytes > ERP_RESPONSE_MAX_BYTES)) {
    throw new AppError('Invalid statement report response cap', 'config-rejected');
  }
  if (entries.length !== 3 || new Set(entries).size !== 3 ||
      !entries.includes('report_name') || !entries.includes('filters') || !entries.includes('ignore_prepared_report') ||
      url.searchParams.get('ignore_prepared_report') !== '1' ||
      !['Trial Balance', 'Profit and Loss Statement', 'Balance Sheet'].includes(url.searchParams.get('report_name') ?? '')) {
    throw new AppError('Invalid statement report request', 'config-rejected');
  }
  try {
    const filters: unknown = JSON.parse(url.searchParams.get('filters') ?? '');
    if (filters === null || typeof filters !== 'object' || Array.isArray(filters) || Object.prototype.hasOwnProperty.call(filters, 'ignore_prepared_report')) throw new Error();
  } catch {
    throw new AppError('Invalid statement report request', 'config-rejected');
  }
}

/**
 * Issues one classified, backoff-retried Frappe/ERPNext REST request. A non-idempotent `POST` is
 * NEVER blindly retried (FR-ENA-042) — every other method retries a transient 429/5xx up to
 * `maxRetries` (honoring `Retry-After`).
 */
export async function erpnextRequest(deps: ErpClientDeps, opts: ErpRequestOptions): Promise<unknown> {
  if (opts.responseNumbers === 'ledger_decimal_text') {
    const supported = (() => {
      try { return JSON.parse('{"v":0.123456789}', (_key, value, context?: { source?: string }) => context?.source === '0.123456789' ? true : value).v === true; }
      catch { return false; }
    })();
    if (!supported) throw new ErpError(0, 'external-unreachable', 'runtime cannot preserve raw ledger decimal tokens', false);
  }
  if (opts.responseNumbers === 'financial_decimal_text') {
    validateFinancialReportPath(opts);
    if (!supportsJsonNumberSource()) throw new ErpError(0, 'external-unreachable', 'Statement report request failed', false);
  }
  const financialMode = opts.responseNumbers === 'financial_decimal_text';
  const safeMode = financialMode || opts.safeDiagnostic === true;
  const diagnosticSignal = opts.safeDiagnostic ? opts.signal : undefined;
  const safeFailure = (): ErpError => new ErpError(0, 'external-unreachable', 'Statement report request failed', true);
  const waitForDiagnostic = async <T>(work: Promise<T>): Promise<T> => {
    if (!diagnosticSignal) return work;
    if (diagnosticSignal.aborted) {
      void work.catch(() => {});
      throw safeFailure();
    }
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => { cleanup(); reject(safeFailure()); };
      const cleanup = () => diagnosticSignal.removeEventListener('abort', onAbort);
      diagnosticSignal.addEventListener('abort', onAbort, { once: true });
      if (diagnosticSignal.aborted) onAbort();
      work.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    });
  };
  const assertDiagnosticActive = () => {
    if (opts.safeDiagnostic && (diagnosticSignal?.aborted || (opts.deadlineAtMs !== undefined && (deps.now?.() ?? Date.now()) >= opts.deadlineAtMs))) throw safeFailure();
  };
  const sleep = deps.sleep ?? defaultSleep;
  const pause = async (ms: number): Promise<void> => {
    try { await sleep(ms); }
    catch (err) {
      if (safeMode) {
        if (financialMode && err instanceof AppError) throw err;
        throw safeFailure();
      }
      throw err;
    }
  };
  const maxRetries = opts.method === 'POST' || opts.safeDiagnostic ? 0 : (deps.maxRetries ?? ERP_DEFAULT_MAX_RETRIES);
  const headers = {
    Authorization: `token ${deps.apiKey}:${deps.apiSecret}`,
    'Content-Type': 'application/json',
  };

  const timeoutMs = deps.timeoutMs ?? ERP_REQUEST_TIMEOUT_MS;
  // #918: the response-body cap, per call (the unpaged endpoints raise it) or the default.
  const maxBodyBytes = opts.maxResponseBytes ?? ERP_RESPONSE_MAX_BYTES;

  const assertWriteWithinDeadline = (): void => {
    const now = deps.now?.() ?? Date.now();
    if ((opts.method === 'POST' && deps.commitDeadlineAtMs !== undefined && now >= deps.commitDeadlineAtMs) ||
        (opts.method !== 'GET' && deps.rangeWriteDeadlineAtMs !== undefined && now >= deps.rangeWriteDeadlineAtMs)) {
      throw new ErpError(
        0,
        'external-unreachable',
        'commit-claim-budget-exhausted: refusing an ERP write past this claim\'s deadline',
        true,
      );
    }
  };

  let attempt = 0;
  for (;;) {
    // Luna round-5 BLOCK 10 — the CLAIM BUDGET, enforced HERE, at the one place every non-idempotent
    // create is issued. `dispatch.ts` checks the budget once before `adapter.commit`, but an ERPNext
    // commit is often several calls (an amend is `cancel` PUT → `create` POST): a slow cancel could
    // push the POST past the outbox's `reconcile_after`, by which time a reconciler may already have
    // reissued the command ⇒ TWO ERP money documents. Past the deadline this claim is possibly already
    // superseded, so the POST is refused and classified RETRYABLE `external-unreachable`: the dispatch
    // marks NOTHING, the outbox row stays `committing` and the reconciler owns it (ADR-0058 §4).
    // Idempotent methods are deliberately unaffected — a submit/cancel/GET stays safely re-issuable,
    // and refusing them would strand a committed document.
    assertWriteWithinDeadline();
    try {
      assertDiagnosticActive();
      if (deps.rateLimiter) await waitForDiagnostic(deps.rateLimiter.acquire());
      assertDiagnosticActive();
    } catch (err) {
      if (safeMode) {
        if (financialMode && err instanceof AppError) throw err;
        throw safeFailure();
      }
      throw err;
    }
    // The limiter may wait until this claim has expired. Recheck immediately before constructing the
    // request so a write cannot start after its outbox ownership window has elapsed.
    assertWriteWithinDeadline();
    let res: Response;
    // Bound the caller's wait for every attempt. A client abort does not establish that remote
    // processing ended, so recovery uses the durable operation witness rather than interpreting this
    // deadline as permission to repeat an external write. The controller/timer is per-attempt and
    // always cleared, so a settled request leaves no dangling timer or handle.
    // #918: the deadline now stays armed until the BODY is fully read too — a host that sends
    // headers and then stalls is hung exactly as much as one that never answers at all (the same
    // model invoicePdf.ts ships for the PDF fetch, #912).
    const controller = new AbortController();
    const deadline = setTimeout(
      () => controller.abort(new Error(`ERPNext request exceeded its ${timeoutMs}ms deadline`)),
      timeoutMs,
    );
    try {
      assertDiagnosticActive();
      res = await waitForDiagnostic(deps.fetchImpl(`${deps.baseUrl}${opts.path}`, {
        method: opts.method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: diagnosticSignal ? AbortSignal.any([controller.signal, diagnosticSignal]) : controller.signal,
        // #655: the base URL is admin-nominated — never follow a redirect (the Authorization header
        // would travel with it). Same policy as the connect-time probes in external-connect /
        // external-set-company; a 3xx is refused below.
        redirect: 'manual',
      }));
    } catch (err) {
      clearTimeout(deadline);
      if (err instanceof Error && err.message === 'ERPNext destination is not permitted') {
        throw new ErpError(0, 'destination_not_permitted', 'ERPNext destination is not permitted', false);
      }
      if (safeMode) {
        if (financialMode && err instanceof AppError && err.code !== 'external-unreachable') throw err;
        if (attempt < maxRetries) {
          attempt += 1;
          await pause(500 * attempt);
          continue;
        }
        throw safeFailure();
      }
      if (attempt < maxRetries) {
        attempt += 1;
        await sleep(500 * attempt);
        continue;
      }
      // Server-only module (creds) — log the real cause; the client-facing error stays typed/generic.
      console.error(`[erpnext-client] fetch failed ${opts.method} ${opts.path}:`, err instanceof Error ? err.message : String(err));
      throw new ErpError(0, 'external-unreachable', err instanceof Error ? err.message : 'ERPNext request failed', true);
    }

    // #918: the timer stays armed through the WHOLE body read. Every response-path branch below —
    // redirect refusal, 429/5xx retry, error/OK body parse, and the return — exits through this
    // try/catch/finally, the ONE place the per-attempt timer is cleared once headers have arrived.
    try {
      // #655: a redirect is a deterministic answer (not retried) and an AMBIGUOUS one for a create, so it
      // is classified `external-unreachable` — the outbox reconciler, not this client, decides what landed.
      // `opaqueredirect` is the fetch-spec form of a manual redirect (status 0); Deno/undici return the 3xx.
      if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
        if (!safeMode) console.error(`[erpnext-client] refused redirect ${res.status} ${opts.method} ${opts.path}`);
        throw new ErpError(
          res.status,
          'external-unreachable',
          safeMode ? 'Statement report request failed' : `ERPNext answered with a redirect (HTTP ${res.status}); redirects are not followed — check the site URL`,
          false,
        );
      }

      if (res.status === 429 || res.status >= 500) {
        const body = await waitForDiagnostic(safeParseBody(res, maxBodyBytes, opts.responseNumbers));
        const parsed = parseFrappeErrorBody(body);
        // The 500-TypeError bucket is non-retryable regardless of method or remaining budget.
        if (res.status === 500 && isTypeErrorBucket(parsed)) {
          throw new ErpError(500, 'commit-rejected', safeMode ? 'Statement report request failed' : parsed.message ?? 'ERPNext server error (TypeError)', false);
        }
        if (attempt < maxRetries) {
          attempt += 1;
          await (safeMode ? pause : sleep)(retryDelayMs(res.headers.get('Retry-After'), attempt));
          continue;
        }
        if (!safeMode) console.error(`[erpnext-client] upstream status=${res.status} code=external-unreachable type=${safeErpErrorType(parsed.excType) ?? 'unknown'}`);
        const error = new ErpError(res.status, 'external-unreachable', safeMode ? 'Statement report request failed' : parsed.message ?? `ERPNext request failed with status ${res.status}`, true);
        error.errorType = safeErpErrorType(parsed.excType);
        throw error;
      }

      const body = await waitForDiagnostic(safeParseBody(res, maxBodyBytes, opts.responseNumbers));
      if (res.status >= 400) {
        const parsed = parseFrappeErrorBody(body);
        const error = new ErpError(res.status, 'commit-rejected', safeMode ? 'Statement report request failed' : parsed.message ?? `ERPNext request failed with status ${res.status}`, true);
        error.errorType = safeErpErrorType(parsed.excType);
        throw error;
      }
      return body;
    } catch (err) {
      if (err instanceof ErpError) throw err; // an already-classified answer flows through untouched
      if (err instanceof BodyTooLargeError) {
        // #918: an over-cap body is a deterministic answer this client refuses to consume — the same
        // policy as a redirect (re-asking cannot shrink it), so it is NOT retried.
        if (!safeMode) console.error(`[erpnext-client] response body over the ${maxBodyBytes}-byte cap ${res.status} ${opts.method} ${opts.path}`);
        throw new ErpError(
          res.status,
          'external-unreachable',
          safeMode ? 'Statement report request failed' : `ERPNext response body exceeded the ${maxBodyBytes}-byte response cap`,
          false,
        );
      }
      // A deadline abort (or a socket failure) WHILE READING the body is classified exactly like the
      // same failure while waiting for headers — same budget, same `external-unreachable` (#918).
      if (attempt < maxRetries) {
        attempt += 1;
        await (safeMode ? pause : sleep)(500 * attempt);
        continue;
      }
      if (safeMode) throw safeFailure();
      console.error(`[erpnext-client] body read failed ${opts.method} ${opts.path}:`, err instanceof Error ? err.message : String(err));
      throw new ErpError(0, 'external-unreachable', err instanceof Error ? err.message : 'ERPNext response body failed', true);
    } finally {
      clearTimeout(deadline);
    }
  }
}

/** Builds `/api/resource/<DocType>[/<name>]`, URL-encoding spaces (and any other reserved chars) in
 *  both the doctype name and the record name (FR-ENA-013). */
function doctypePath(doctype: string, name?: string): string {
  const base = `/api/resource/${encodeURIComponent(doctype)}`;
  return name !== undefined ? `${base}/${encodeURIComponent(name)}` : base;
}

/**
 * Frappe's real `/api/resource/<DocType>[/<name>]` single-doc response (POST create / GET single /
 * PUT update-submit-cancel) is wrapped in `{data: {...fields}}` (task 6.4 fix-round,
 * live-bench-discovered 2026-07-12 — no prior unit test observed a real HTTP round-trip, since no
 * e2e ever reached one before task 6.4 wired the money outbox). Unwraps ONLY when a non-array object
 * `.data` key is present (the real envelope shape) — a `.data` ARRAY (the list-query shape,
 * `listDocNamesByAnchor`'s own endpoint) and any other shape (every existing mocked test fixture,
 * which returns the flat fields directly) pass through UNCHANGED, so no existing test needs updating.
 */
export function unwrapFrappeDoc(body: unknown): unknown {
  if (
    body !== null &&
    typeof body === 'object' &&
    'data' in body &&
    (body as { data: unknown }).data !== null &&
    typeof (body as { data: unknown }).data === 'object' &&
    !Array.isArray((body as { data: unknown }).data)
  ) {
    return (body as { data: unknown }).data;
  }
  return body;
}

/** `POST /api/resource/<DocType>` — insert as draft. Never blindly retried (FR-ENA-042); a
 *  duplicate-create risk on retry is guarded by the outbox above this module, not here. */
export async function createDoc(deps: ErpClientDeps, doctype: string, body: unknown): Promise<unknown> {
  return unwrapFrappeDoc(await erpnextRequest(deps, { method: 'POST', path: doctypePath(doctype), body }));
}

/** `GET /api/resource/<DocType>/<name>` — used for the post-submit re-fetch (R9 §5 stale-status
 *  trap) and for reference lookups (e.g. `GET Company/<name>`). */
export async function getDoc(deps: ErpClientDeps, doctype: string, name: string): Promise<unknown> {
  return unwrapFrappeDoc(await erpnextRequest(deps, { method: 'GET', path: doctypePath(doctype, name) }));
}

/** `PUT /api/resource/<DocType>/<name>` `{docstatus:1}` — submit (FR-ENA-044). */
export async function submitDoc(deps: ErpClientDeps, doctype: string, name: string): Promise<unknown> {
  return unwrapFrappeDoc(await erpnextRequest(deps, { method: 'PUT', path: doctypePath(doctype, name), body: { docstatus: 1 } }));
}

/** ERPNext v16 Budget's range lifecycle submits the exact full document just read back from ERP. */
export function submitFetchedDoc(deps: ErpClientDeps, doc: Record<string, unknown>): Promise<unknown> {
  return erpnextRequest(deps, { method: 'POST', path: '/api/method/frappe.client.submit', body: { doc } });
}

/** `PUT /api/resource/<DocType>/<name>` `{docstatus:2}` — cancel (OQ-8: stock REST enforces
 *  cancel-only, never delete, on a once-submitted doc). */
export async function cancelDoc(deps: ErpClientDeps, doctype: string, name: string): Promise<unknown> {
  return unwrapFrappeDoc(await erpnextRequest(deps, { method: 'PUT', path: doctypePath(doctype, name), body: { docstatus: 2 } }));
}

/** `DELETE /api/resource/<DocType>/<name>` — ERPNext deletes only a draft (a submitted document is cancelled, never
 *  deleted). Used to replace a draft the create itself left behind (#895 `lookUpByKeyFirst`). */
export async function deleteDoc(deps: ErpClientDeps, doctype: string, name: string): Promise<void> {
  await erpnextRequest(deps, { method: 'DELETE', path: doctypePath(doctype, name) });
}

/** `PUT /api/resource/<DocType>/<name>` with a plain field patch, no `docstatus` (task 3.3) — a
 *  non-submittable doctype (a party — Supplier/Customer) has no docstatus lifecycle, so its update
 *  is a direct field PUT (never `submitDoc`/`cancelDoc`'s docstatus transition). */
export async function updateDoc(deps: ErpClientDeps, doctype: string, name: string, body: unknown): Promise<unknown> {
  return unwrapFrappeDoc(await erpnextRequest(deps, { method: 'PUT', path: doctypePath(doctype, name), body }));
}

/** `GET /api/method/<rpc>` — the Frappe RPC surface (e.g. the version handshake). */
export function callMethod(deps: ErpClientDeps, methodPath: string): Promise<unknown> {
  return erpnextRequest(deps, { method: 'GET', path: `/api/method/${methodPath}` });
}

/** A successful list response must carry `data` as an array. A missing/non-array envelope (a gateway
 *  page, malformed JSON, a changed shape) is an UNCONFIRMED read, never an empty one: recovery treats
 *  `[]` as a confirmed miss and would mint a second money document (THEME-DATA-07). Only a validated
 *  empty array means "ERP holds nothing". `external-unreachable` keeps the row in-flight for retry. */
function requireListData<T>(res: unknown): T[] {
  const data = (res as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) throw new AdapterError('external-unreachable', 'ERPNext returned an unreadable list response; the outcome is unconfirmed');
  return data as T[];
}

/**
 * The ADR-0058 §3 recovery-probe query: list the `name`s of `<DocType>` docs whose stock anchor
 * field (`anchorField`) carries the idempotency key
 * (`GET /api/resource/<DocType>?filters=[[<anchorField>,"like","%<key>%"]`).
 * Returns at most `limit` names (default 1 — an idempotency key stamps exactly one doc). A `GET` is
 * idempotent so the standard retry/backoff applies (unlike a create POST). The anchor stamp is
 * written by `adapter.ts`'s `stampAnchor` on every create; the anchor FIELD is per-doctype
 * (doctypeRegistry's `anchorField` — 'remarks' for PI/Purchase Receipt, 'reference_no' for Payment
 * Entry per the DIRECTOR RULING, ADR-0058 §3).
 */
export async function listDocNamesByAnchor(
  deps: ErpClientDeps,
  doctype: string,
  anchorField: string,
  idempotencyKey: string,
  limit = 1,
): Promise<string[]> {
  // Luna BLOCK 1: the key is caller-supplied — escape `LIKE` metacharacters so it can only match
  // ITSELF (an unescaped `%`/`_` would turn the probe into a wildcard search and let recovery adopt
  // somebody else's money document). The leading/trailing `%` stay real wildcards: the anchor value
  // is the key, but the surrounding-tolerant match is what the live bench verified (ADR-0058 §3).
  const filters = encodeURIComponent(JSON.stringify([[anchorField, 'like', `%${escapeLikePattern(idempotencyKey)}%`]]));
  const path = `${doctypePath(doctype)}?filters=${filters}&limit_page_length=${limit}`;
  const res = await erpnextRequest(deps, { method: 'GET', path });
  const data = requireListData<{ name?: unknown }>(res);
  return data.map((d) => String(d.name)).filter((n) => n !== 'undefined');
}

/** A Frappe filter tuple `[field, operator, value]` (server-filterable columns only — child-table
 *  fields like Payment Entry `references` are NOT filterable and must be matched after `getDoc`). */
export type ErpFilter = [string, string, string | number];

/**
 * List `<DocType>` doc `name`s matching a conjunction of server-filterable `filters` (the C-1 composite
 * PE recovery probe, ADR-0058 §4 — when the mutable `reference_no` anchor alone cannot find a landed
 * Payment Entry, a deterministic party_type+party+paid_amount+creation-window conjunction narrows the
 * candidates before a child-table `references` match). A `GET`, so the standard retry/backoff applies.
 */
export async function listDocNamesByFilters(
  deps: ErpClientDeps,
  doctype: string,
  filters: ErpFilter[],
  limit = 20,
  orderBy?: string,
): Promise<string[]> {
  const rows = await listDocsByFilters(deps, doctype, filters, ['name'], limit, orderBy);
  if (orderBy && rows.some((row) => typeof row.name !== 'string' || !row.name)) throw new Error('Invalid ERP candidate name');
  return rows.map((d) => String(d.name)).filter((n) => n !== 'undefined');
}

/**
 * The same server-filtered list, but returning the requested `fields` instead of only `name` — so a
 * caller can decide on ERP-side state (⚑ HIGH-1: the budget upsert must see each grain occupant's
 * `docstatus`, because a DRAFT rival blocks a create exactly as a submitted one does while being
 * invisible to a `docstatus = 1` filter). Frappe returns only whitelisted/queryable fields; a field it
 * does not return is simply absent from the row, never a fabricated default.
 */
export async function listDocsByFilters(
  deps: ErpClientDeps,
  doctype: string,
  filters: ErpFilter[],
  fields: string[],
  limit = 20,
  orderBy?: string,
): Promise<Array<Record<string, unknown>>> {
  const encoded = encodeURIComponent(JSON.stringify(filters));
  const encodedFields = encodeURIComponent(JSON.stringify(fields));
  const path = `${doctypePath(doctype)}?filters=${encoded}&fields=${encodedFields}&limit_page_length=${limit}${orderBy ? `&order_by=${encodeURIComponent(orderBy)}` : ''}`;
  const res = await erpnextRequest(deps, { method: 'GET', path });
  return requireListData<Record<string, unknown>>(res);
}

/**
 * Keyset-paged ERP candidate scan for safety decisions that require a complete result. Offset paging can
 * skip or duplicate a Budget when a Desk user inserts one between requests; `name > lastName` keeps the
 * scan monotonic. A full page budget without a short terminal page is ambiguous and fails closed.
 */
export async function listDocsByFiltersPaged(
  deps: ErpClientDeps,
  doctype: string,
  filters: ErpFilter[],
  fields: string[],
  options: { pageSize?: number; maxPages?: number } = {},
): Promise<Array<Record<string, unknown>>> {
  const pageSize = options.pageSize ?? 100;
  const maxPages = options.maxPages ?? 100;
  if (!Number.isInteger(pageSize) || pageSize < 1 || !Number.isInteger(maxPages) || maxPages < 1) {
    throw new ErpError(0, 'external-unreachable', 'Invalid ERP pagination limits', true);
  }
  const result: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  let lastName: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const pageFilters = lastName === null ? filters : [...filters, ['name', '>', lastName] as ErpFilter];
    const rows = await listDocsByFilters(deps, doctype, pageFilters, fields, pageSize, 'name asc');
    if (rows.length > pageSize) {
      throw new ErpError(0, 'external-unreachable', 'ERP pagination returned an oversized page', true);
    }
    for (const row of rows) {
      if (typeof row.name !== 'string' || row.name === '' || (lastName !== null && row.name <= lastName) || seen.has(row.name)) {
        throw new ErpError(0, 'external-unreachable', 'ERP pagination returned an ambiguous document identity', true);
      }
      seen.add(row.name);
      lastName = row.name;
      result.push(row);
    }
    if (rows.length < pageSize) return result;
  }
  throw new ErpError(0, 'external-unreachable', 'ERP pagination exceeded its complete-page budget', true);
}
