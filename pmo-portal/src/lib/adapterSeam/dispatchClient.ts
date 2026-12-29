/**
 * The FE transport for an externally-owned task write (ADR-0056, FR-CUA-022/023/024): invokes the
 * `adapter-dispatch` edge function with a PMO-domain-language command and maps a failure onto the
 * shared `AppError` code vocabulary (`commit-rejected` | `external-unreachable`) the rest of the
 * app already classifies via `classifyMutationError`/`classifyExternalError`. Browser-only (the FE
 * `supabase` singleton) — relative imports kept for consistency with the adapterSeam directory.
 */
import { supabase } from '../supabase/client.ts';
import { AppError } from '../appError.ts';
import { invokeWithTimeout } from '../supabase/invokeWithTimeout.ts';
import type { AdapterOperation, CommandResult, PmoRecord } from './contract.ts';

interface DispatchErrorBody {
  error?: string;
  message?: string;
  /** A typed refusal reason (stock: the setup condition), for the caller to word. */
  reason?: string;
}

/** `BW001` (the work-order over-invoice fence, 0262) and `55000` (a withdrawn claim raises no invoice, 0250) are the
 *  database's own 422 refusals, raised before any ERP write: the caller names them in the user's language (#785).
 *  `payment-in-flight-for-bill` is the 409 for a second ERPNext payment on a bill that already has one in flight. */
const KNOWN_CODES = new Set(['commit-rejected', 'external-unreachable', 'BW001', '55000', 'payment-in-flight-for-bill', 'stock-command-refused', 'stock-actor-refused', 'command-held']);

/** 55000 is also the refusal of a claim with an open billing stage (1021). The reply carries no detail key, so the
 *  database's own sentence is what tells it from a withdrawn claim; the caller words it in the person's language (#3090). */
const BILLING_STAGES_OPEN = /^complete every billing stage of this claim\b/;

/**
 * Reads the edge function's JSON error body off a `FunctionsHttpError`'s `.context` Response
 * (the same pattern as `admin-invite-user` in `db/adminUsers.ts` — `FunctionsHttpError` doesn't
 * parse the body itself). Returns `undefined` when there is no context or the body isn't JSON.
 */
async function readErrorBody(error: unknown): Promise<DispatchErrorBody | undefined> {
  const context = (error as { context?: Response } | null | undefined)?.context;
  if (!context || typeof context.clone !== 'function') return undefined;
  try {
    return (await context.clone().json()) as DispatchErrorBody;
  } catch {
    return undefined;
  }
}

/** A network failure (FunctionsFetchError) exposes NO HTTP Response on `.context` — the fetch was
 *  rejected (DNS / connection / refused), so the request never reached the edge fn. Distinguish from
 *  a FunctionsHttpError, which carries a `.context: Response` (a non-2xx status with a body). */
function hasHttpResponse(error: unknown): boolean {
  const ctx = (error as { context?: Response } | null | undefined)?.context;
  return !!ctx && typeof (ctx as Response).clone === 'function';
}

/**
 * Pure classification of a dispatch error into `{ code, message }` (review fix #5). The precedence:
 *   1. a KNOWN structured code from the body (`commit-rejected` | `external-unreachable` | `BW001` | `55000` | `payment-in-flight-for-bill`) wins;
 *   2. a NETWORK failure (no HTTP response on `.context`) → `external-unreachable` with a GENERIC
 *      message — the raw fetch string ('name resolution failed', 'Failed to send a request…') is
 *      NEVER surfaced to the user;
 *   3. otherwise (an HTTP failure with no/unknown structured code) → `undefined` code + the body's
 *      message (a controlled edge-fn message) or a generic fallback.
 * Pure + tested so the network path is pinned independently of the supabase singleton.
 */
export function classifyDispatchError(
  error: unknown,
  body: DispatchErrorBody | undefined,
): { code: string | undefined; message: string } {
  if (body?.error === '55000' && BILLING_STAGES_OPEN.test(body.message ?? '')) {
    return { code: 'billing-stages-incomplete', message: body.message! };
  }
  if (body?.error && KNOWN_CODES.has(body.error)) {
    return { code: body.error, message: body.message ?? 'The dispatch request failed' };
  }
  if (!hasHttpResponse(error)) {
    return { code: 'external-unreachable', message: 'The external system could not be reached' };
  }
  return { code: undefined, message: body?.message ?? 'The dispatch request failed' };
}

/** Options for a multi-domain dispatch (task 1.11, ADR-0058). `idempotencyKey` is minted by the
 *  caller (repository seam, task 1.10) for a non-read-only `erpnext`-tier money command — the served
 *  dispatch enforces its presence for that tier/operation combination (rejects a missing key as
 *  `commit-rejected`/`missing-idempotency-key`). P0 (reference) and P1 (ClickUp tasks) never pass it. */
export interface DispatchDomainCommandOptions {
  idempotencyKey?: string;
  /** Override the bounded dispatch timeout (ms). Defaults to `DEFAULT_INVOKE_TIMEOUT_MS`. A hanging/
   *  unreachable ERP push fails fast as `external-unreachable` rather than freezing the calling UI. */
  timeoutMs?: number;
}

/** Shared transport: POST `functions/v1/adapter-dispatch` with `{ domain, operation, record[, idempotencyKey] }`.
 *  `idempotencyKey` is included in the body ONLY when supplied — an omitted options arg produces the
 *  exact pre-1.11 body shape (byte-for-byte for every existing caller). */
async function invokeDispatch(
  domain: string,
  operation: AdapterOperation,
  record: PmoRecord,
  options?: DispatchDomainCommandOptions,
): Promise<CommandResult> {
  const body: { domain: string; operation: AdapterOperation; record: PmoRecord; idempotencyKey?: string } = {
    domain,
    operation,
    record,
  };
  if (options?.idempotencyKey) body.idempotencyKey = options.idempotencyKey;
  // Bound the invoke: a reachable `adapter-dispatch` fronting a slow/down ERP would otherwise hang
  // forever, freezing the calling UI (the AC-732 budget-activate confirm dialog). A timeout surfaces
  // as `external-unreachable` (the synthetic error is shaped like a FunctionsFetchError — no HTTP
  // Response on `.context` — so `classifyDispatchError` treats it as a network failure, never a
  // false success). Money-safety: the durable outbox/sweep still owns eventual consistency.
  const { data, error } = await invokeWithTimeout(
    supabase.functions.invoke<CommandResult>('adapter-dispatch', { body }),
    options?.timeoutMs,
  );
  if (error) {
    const errorBody = await readErrorBody(error);
    const { code, message } = classifyDispatchError(error, errorBody);
    throw new AppError(message, code, code === 'commit-rejected' && typeof errorBody?.reason === 'string' ? errorBody.reason : undefined);
  }
  if (!data) throw new AppError('The dispatch request returned no result');
  return data;
}

/**
 * Dispatch a task command through `adapter-dispatch` (POST `functions/v1/adapter-dispatch`,
 * `{ domain: 'tasks', operation, record }`). Resolves with the edge function's `CommandResult`
 * (external id + canonical PMO record) on success; throws an `AppError` — code `commit-rejected`
 * or `external-unreachable` when the edge function classified it, otherwise the raw message —
 * on failure.
 */
export async function dispatchTaskCommand(
  operation: AdapterOperation,
  record: PmoRecord,
): Promise<CommandResult> {
  return invokeDispatch('tasks', operation, record);
}

/**
 * Dispatch a command for ANY externally-owned domain (task 1.11, generalizes `dispatchTaskCommand`
 * for P2's `procurement`/`companies` — ADR-0055/ADR-0058). Same transport + error classification;
 * threads an optional `idempotencyKey` for the erpnext money path.
 */
export async function dispatchDomainCommand(
  domain: string,
  operation: AdapterOperation,
  record: PmoRecord,
  options?: DispatchDomainCommandOptions,
): Promise<CommandResult> {
  return invokeDispatch(domain, operation, record, options);
}
