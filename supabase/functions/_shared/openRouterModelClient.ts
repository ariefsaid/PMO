/**
 * OpenRouterModelClient — ModelClient implementation calling OpenRouter's
 * chat-completions API (POST /chat/completions). OpenRouter's API IS the OpenAI
 * chat-completions shape, so this transport is a near-direct pass-through.
 *
 * FR-MC-008..012, NFR-MC-SEC-004/005, NFR-MC-PERF-001 (non-streaming — MC-OD-007).
 * Pure: no Deno globals (fetch/AbortController/setTimeout are Web-standard) —
 * importable in Vitest with fetch mocked (ADR-0039 decision 7).
 */
import type { ModelAttempt, ModelClient, ModelClientParams, ModelResponse } from './modelClient.ts';

/** Thrown when every transport attempt failed; carries the per-attempt record for telemetry (FR-AIO-002). */
export class ModelTransportError extends Error {
  attempts: ModelAttempt[];
  constructor(message: string, attempts: ModelAttempt[]) {
    super(message);
    this.name = 'ModelTransportError';
    this.attempts = attempts;
  }
}

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const REQUEST_TIMEOUT_MS = 30_000;
// AUDIT-C1 (2026-07-04 audit, Reliability C-1): bounded retry on transient upstream failures
// (network error, 429, 5xx) so a single provider blip no longer terminates the whole turn.
// NOT retried: timeouts (30s × retries would blow the edge-fn wall clock), non-429 4xx (caller
// error), malformed bodies (response already consumed). Usage stays single-recorded — only the
// final successful attempt returns a usage block to the handler.
const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 400;

/**
 * OpenRouter `provider` routing preferences (subset we use). Controls WHICH backend serves the
 * pinned model slug — decisive for both prompt-cache economics (a stable backend keeps the shared
 * static prefix warm) and data privacy (`only` hard-restricts routing to a vetted allow-list, so the
 * agent never falls through to a host that trains on request data).
 * See 2026-07-09-agent-model-cost-optimization plan (in git history).
 */
export interface OpenRouterProviderPolicy {
  /** Deterministic backend preference order (provider slugs). Preferred first → cache locality. */
  order?: string[];
  /** Hard allow-list — routing is RESTRICTED to these slugs (the privacy guarantee). */
  only?: string[];
  /** Deny-list — never route to these slugs. */
  ignore?: string[];
  /** Rank the remaining/eligible providers. `order` still wins for listed slugs. */
  sort?: 'throughput' | 'price' | 'latency';
  /** Allow OpenRouter to fall back to the next eligible provider on a blip (default true). */
  allow_fallbacks?: boolean;
  /** `'deny'` further restricts to providers that do NOT retain request data at all. */
  data_collection?: 'allow' | 'deny';
}

/**
 * No-train provider order (owner decisions 2026-07-10 privacy; 2026-10-23 cost efficiency and no
 * China-based hosts). `only` (below) hard-restricts routing to exactly this set, so a fallback can
 * never land on a host that TRAINS on request data. Order = measured quality, then cost per agent
 * task (OpenRouter prices for deepseek-v4.1-flash-1017, 2026-10-23, typical cached agent turn):
 *   Relace ~$0.0017 (best-scoring runs; passes `data_collection: 'deny'`) · DeepInfra ~$0.0017
 *   (no retention, US) · GMICloud ~$0.0034 (US) · DigitalOcean ~$0.0056 (no retention, US) ·
 *   OpenAI — serves only the fallback MODEL (DEFAULT_FALLBACK_MODELS), used when no host above
 *   can serve the primary; OpenAI retains API data (up to 30 days) but does not train on it.
 *
 * ⚠ PROVIDER SLUGS — verify each against openrouter.ai/<model>/providers BEFORE a prod deploy:
 * a wrong slug in `only` silently drops that host from eligibility (worst case, if all are wrong,
 * routing fails). Confirmed against the deepseek-v4.1-flash-1017 and gpt-6-luna endpoint lists on
 * 2026-10-23; re-check when either model changes. All are overridable via
 * AGENT_PROVIDER_ORDER / AGENT_PROVIDER_ONLY secrets — fix a slug without a code deploy.
 */
export const NO_TRAIN_FALLBACK_ORDER: readonly string[] = [
  'relace',
  'deepinfra',
  'gmicloud',
  'digitalocean',
  'openai',
];

/** Second model OpenRouter tries when the primary has no eligible host (owner 2026-10-23). */
export const DEFAULT_FALLBACK_MODELS: readonly string[] = ['openai/gpt-6-luna'];

/** AGENT_MODEL_FALLBACKS: unset → default; '' → no model fallback; comma list → replaces it. */
export function fallbackModelsFromEnv(v: string | undefined): string[] {
  return parseSlugList(v) ?? [...DEFAULT_FALLBACK_MODELS];
}

/**
 * Default: prefer the green hosts, cascade down the vetted no-train fallback order, and `only`-
 * restrict routing to that set (never a training host). `allow_fallbacks` lets it walk the order.
 * Overridable per deploy via providerPolicyFromEnv (secrets, no code change).
 */
export const DEFAULT_PROVIDER_POLICY: OpenRouterProviderPolicy = {
  order: [...NO_TRAIN_FALLBACK_ORDER],
  only: [...NO_TRAIN_FALLBACK_ORDER],
  allow_fallbacks: true,
};

/** Parse a comma-separated slug list; undefined stays undefined, '' → [] (explicit clear). */
function parseSlugList(v: string | undefined): string[] | undefined {
  if (v === undefined) return undefined;
  return v.split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * Build a provider policy from edge-function env (pure — no Deno globals, so it is unit-testable).
 * Defaults are the no-train fallback tier (see DEFAULT_PROVIDER_POLICY); every knob is an escape
 * hatch so the owner can trade privacy↔latency↔cache without a code deploy:
 *   AGENT_PROVIDER_ORDER           comma slugs; '' drops the preference order.
 *   AGENT_PROVIDER_ONLY            comma slugs (hard allow-list); '' DISABLES the restriction.
 *   AGENT_PROVIDER_IGNORE          comma slugs to never route to.
 *   AGENT_PROVIDER_SORT            throughput|price|latency (rank within the allow-list).
 *   AGENT_PROVIDER_ALLOW_FALLBACKS 'false' disables fallbacks (default: enabled).
 *   AGENT_PROVIDER_DATA_COLLECTION 'deny' (green-only, no retention) | 'allow' (opt-in; default: unset).
 * The `only` safety allow-list stays ON by default (even in sort mode) unless AGENT_PROVIDER_ONLY=''.
 */
export function providerPolicyFromEnv(env: {
  AGENT_PROVIDER_ORDER?: string;
  AGENT_PROVIDER_ONLY?: string;
  AGENT_PROVIDER_IGNORE?: string;
  AGENT_PROVIDER_SORT?: string;
  AGENT_PROVIDER_ALLOW_FALLBACKS?: string;
  AGENT_PROVIDER_DATA_COLLECTION?: string;
}): OpenRouterProviderPolicy {
  const policy: OpenRouterProviderPolicy = {
    allow_fallbacks: env.AGENT_PROVIDER_ALLOW_FALLBACKS !== 'false',
  };
  const sort = env.AGENT_PROVIDER_SORT;
  if (sort === 'throughput' || sort === 'price' || sort === 'latency') policy.sort = sort;
  if (env.AGENT_PROVIDER_DATA_COLLECTION === 'deny' || env.AGENT_PROVIDER_DATA_COLLECTION === 'allow') {
    policy.data_collection = env.AGENT_PROVIDER_DATA_COLLECTION;
  }

  const order = parseSlugList(env.AGENT_PROVIDER_ORDER);
  if (order !== undefined) {
    if (order.length > 0) policy.order = order; // '' → intentionally no preference order
  } else if (policy.sort === undefined) {
    policy.order = [...NO_TRAIN_FALLBACK_ORDER]; // default preference (dropped only when sorting)
  }

  // The `only` no-train allow-list is the SINGLE control keeping the user's business-data transcript
  // off training/retention backends, so it fails SAFE: unset OR empty ('') → the default allow-list
  // stays ON. Disabling it requires the DELIBERATE sentinel '*' (audit finding 1: an empty secret
  // must never silently drop the privacy wall), and even then we warn loudly.
  const onlyRaw = env.AGENT_PROVIDER_ONLY;
  if (onlyRaw !== undefined && onlyRaw.trim() === '*') {
    console.warn(
      '[agent] AGENT_PROVIDER_ONLY=* — the no-train provider allow-list is DISABLED; request data may reach training/retention backends.',
    );
    // policy.only intentionally left unset (unrestricted routing).
  } else {
    const only = parseSlugList(onlyRaw);
    // Explicit non-empty list → use it; anything else (unset/empty/whitespace) → safe default.
    policy.only = only && only.length > 0 ? only : [...NO_TRAIN_FALLBACK_ORDER];
  }

  const ignore = parseSlugList(env.AGENT_PROVIDER_IGNORE);
  if (ignore && ignore.length > 0) policy.ignore = ignore;

  return policy;
}

/**
 * Env-read transport override (eval-only). Production never sets these, so the deployed
 * behaviour stays OpenRouter with OPENROUTER_API_KEY and the resolved model id.
 * Names are generic on purpose: the key VALUE comes from the caller's environment; nothing
 * here fetches secrets or names a vault/item.
 */
export interface ModelOverrideEnv {
  AGENT_MODEL_BASE_URL?: string;
  AGENT_MODEL_API_KEY?: string;
  AGENT_MODEL_ID?: string;
  /** Optional `name=value;name2=value2` extra headers the override provider requires (e.g. a session id). */
  AGENT_MODEL_EXTRA_HEADERS?: string;
}

export interface ModelTransportOverride {
  /** OpenAI-compatible base URL (no trailing slash); `/chat/completions` is appended. */
  baseUrl: string;
  apiKey: string;
  /** Model id sent instead of every caller's model (so a production slug never reaches the other provider). */
  model: string;
  /** Extra request headers, sent only while the override is active (provider routing requirements). */
  extraHeaders?: Record<string, string>;
}

/** Parse `name=value;name2=value2`; blank/invalid pairs are ignored. */
function parseExtraHeaders(raw: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const pair of (raw ?? '').split(';')) {
    const separator = pair.indexOf('=');
    if (separator <= 0) continue;
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (name && value) headers[name] = value;
  }
  return headers;
}

/**
 * Read the optional transport override — all three names, or none. A partial set is a
 * misconfiguration and throws: a half-switched eval run must never silently call the
 * production provider with the wrong key or slug.
 */
export function modelOverrideFromEnv(env: ModelOverrideEnv): ModelTransportOverride | undefined {
  const baseUrl = env.AGENT_MODEL_BASE_URL?.trim();
  const apiKey = env.AGENT_MODEL_API_KEY?.trim();
  const model = env.AGENT_MODEL_ID?.trim();
  if (!baseUrl && !apiKey && !model) return undefined;
  if (!baseUrl || !apiKey || !model) {
    throw new Error(
      'model override requires AGENT_MODEL_BASE_URL, AGENT_MODEL_API_KEY and AGENT_MODEL_ID together',
    );
  }
  const extraHeaders = parseExtraHeaders(env.AGENT_MODEL_EXTRA_HEADERS);
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    apiKey,
    model,
    ...(Object.keys(extraHeaders).length > 0 ? { extraHeaders } : {}),
  };
}

export interface OpenRouterModelClientOptions {
  /** OpenRouter key. Optional only because a transport override carries its own key. */
  apiKey?: string;
  /** Eval-only transport override (see modelOverrideFromEnv). Unset ⇒ today's OpenRouter transport. */
  override?: ModelTransportOverride;
  /** Backend routing policy (default: privacy-first no-train pin). See providerPolicyFromEnv. */
  provider?: OpenRouterProviderPolicy;
  /** Models tried after the primary (OpenRouter `models`). Default DEFAULT_FALLBACK_MODELS; [] disables. */
  fallbackModels?: readonly string[];
  /** Test seam — override the retry backoff base (default 400ms). */
  retryBaseDelayMs?: number;
}

interface OpenRouterChoice {
  finish_reason: string;
  message: {
    role: 'assistant';
    content: string | null;
    tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>;
  };
}

interface OpenRouterResponseBody {
  model: string;
  choices: OpenRouterChoice[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    cost?: number;
    // OpenAI-compatible detail objects OpenRouter returns on every response (Usage Accounting):
    // cached_tokens = prompt tokens served from the provider prefix cache; reasoning_tokens =
    // thinking tokens in the output. Both are subsets of their parent count; absent ⇒ unreported.
    prompt_tokens_details?: { cached_tokens?: number };
    completion_tokens_details?: { reasoning_tokens?: number };
  };
}

/**
 * Minimal shape validation for a parsed OpenRouter response's choices[0], run before
 * any field is read — a malformed/truncated upstream body must never propagate a raw
 * parse error or partial body into a thrown Error (NFR-MC-SEC-004/005).
 */
function isValidChoice(choice: unknown): choice is OpenRouterChoice {
  if (typeof choice !== 'object' || choice === null) return false;
  const c = choice as Partial<OpenRouterChoice>;
  if (typeof c.finish_reason !== 'string') return false;
  if (typeof c.message !== 'object' || c.message === null) return false;
  if (c.message.tool_calls !== undefined && !Array.isArray(c.message.tool_calls)) return false;
  return true;
}

export class OpenRouterModelClient implements ModelClient {
  private readonly apiKey: string;
  private readonly override?: ModelTransportOverride;
  private readonly provider: OpenRouterProviderPolicy;
  private readonly fallbackModels: readonly string[];
  private readonly retryBaseDelayMs: number;

  constructor(options: OpenRouterModelClientOptions) {
    this.override = options.override;
    // The override's key wins: an override run must never send the OpenRouter key to another host.
    this.apiKey = options.override?.apiKey ?? options.apiKey ?? '';
    if (!this.apiKey) throw new Error('OpenRouterModelClient requires an API key');
    this.provider = options.provider ?? DEFAULT_PROVIDER_POLICY;
    this.fallbackModels = options.fallbackModels ?? DEFAULT_FALLBACK_MODELS;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? RETRY_BASE_DELAY_MS;
  }

  /** OpenRouter `models`: the primary first, then fallbacks other than the primary; omitted when none. */
  private modelsField(primary: string): { models?: string[] } {
    const rest = this.fallbackModels.filter((m) => m !== primary);
    return rest.length > 0 ? { models: [primary, ...rest] } : {};
  }

  /** Exponential backoff + proportional jitter: ~400ms, ~800ms at the default base. */
  private backoff(attempt: number): Promise<void> {
    const delay = this.retryBaseDelayMs * 2 ** (attempt - 1) * (1 + Math.random() * 0.25);
    return new Promise((resolve) => setTimeout(resolve, delay));
  }

  /** Stable coarse code for a failed attempt's HTTP status (#1532 retry observability). */
  private static errorCodeFor(status: number): ModelAttempt['errorCode'] {
    return status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR';
  }

  /** One transport attempt: fetch with the 30s abort window, throwing the scrubbed errors. */
  private async attemptFetch(params: ModelClientParams): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    // Override = an OpenAI-compatible provider (eval runs). Unset = OpenRouter, byte-for-byte today's request.
    const overridden = this.override !== undefined;
    const url = this.override
      ? `${this.override.baseUrl}/chat/completions`
      : OPENROUTER_URL;
    try {
      return await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          // Provider-specific request headers (e.g. a routing/session id), only under the override.
          ...(this.override?.extraHeaders ?? {}),
        },
        body: JSON.stringify({
          model: this.override?.model ?? params.model,
          // OpenRouter-only: model fallback slugs and provider routing. Omitted under the override.
          ...(overridden || params.noFallback ? {} : this.modelsField(params.model)),
          max_tokens: params.max_tokens,
          messages: params.messages,
          ...(params.tools ? { tools: params.tools } : {}),
          ...(params.tool_choice ? { tool_choice: params.tool_choice } : {}),
          ...(params.temperature !== undefined ? { temperature: params.temperature } : {}),
          // Backend routing policy (default: no-train pin — DEFAULT_PROVIDER_POLICY). A stable,
          // pinned backend keeps the shared static prefix warm (prompt-cache economics); the privacy
          // guarantee is held by the `only` no-train allow-list (NOT data_collection, which the
          // default leaves unset). The owner re-trades privacy↔latency↔cache via AGENT_PROVIDER_*.
          // Also OpenRouter-only, so omitted under the override.
          ...(overridden ? {} : {
            provider: this.provider,
            // Retained for older OpenRouter behavior; usage accounting is now returned unconditionally
            // (this flag is a no-op on current OpenRouter, harmless to keep).
            usage: { include: true },
          }),
        }),
        // The caller's signal also covers reading the body, which happens after this method returns.
        signal: params.signal ? AbortSignal.any([controller.signal, params.signal]) : controller.signal,
      });
    } catch (err) {
      throw new Error(
        params.signal?.aborted || (err instanceof Error && err.name === 'AbortError')
          ? 'OpenRouter request timed out'
          : 'OpenRouter request failed',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async create(params: ModelClientParams): Promise<ModelResponse> {
    let response!: Response;
    // Retry observability (#1532 S1, FR-AIO-001/002): every failed transport attempt is recorded
    // (status, stable code, wall time) so the trace can show a provider outage as wasted calls.
    const attempts: ModelAttempt[] = [];
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const startedAt = Date.now();
      try {
        response = await this.attemptFetch(params);
      } catch (err) {
        const latencyMs = Date.now() - startedAt;
        // Timeouts are terminal (30s × retries would blow the fn wall clock); plain network
        // failures ('OpenRouter request failed', no status suffix) are transient.
        if (!(err instanceof Error) || err.message !== 'OpenRouter request failed') {
          attempts.push({ ok: false, errorCode: 'NETWORK', latencyMs });
          throw new ModelTransportError(err instanceof Error ? err.message : 'OpenRouter request failed', attempts);
        }
        attempts.push({ ok: false, errorCode: 'NETWORK', latencyMs });
        if (attempt === MAX_ATTEMPTS) throw new ModelTransportError(err.message, attempts);
        await this.backoff(attempt);
        continue;
      }
      if (response.ok) break;
      attempts.push({ ok: false, httpStatus: response.status, errorCode: OpenRouterModelClient.errorCodeFor(response.status), latencyMs: Date.now() - startedAt });
      const transientError = new Error(`OpenRouter request failed: ${response.status}`);
      // 429 + 5xx are transient upstream conditions; other non-2xx are terminal caller errors.
      if (response.status !== 429 && response.status < 500) throw new ModelTransportError(transientError.message, attempts);
      if (attempt === MAX_ATTEMPTS) throw new ModelTransportError(transientError.message, attempts);
      await this.backoff(attempt);
    }

    let body: OpenRouterResponseBody;
    try {
      body = (await response.json()) as OpenRouterResponseBody;
    } catch {
      // Never surface the raw parse error/body — it may echo back secret-looking
      // upstream content (NFR-MC-SEC-004/005).
      throw new Error('OpenRouter response malformed');
    }

    const choice = body.choices?.[0];
    if (!isValidChoice(choice)) {
      throw new Error('OpenRouter response malformed');
    }

    return {
      finish_reason: choice.finish_reason,
      message: {
        role: 'assistant',
        content: choice.message.content,
        tool_calls: choice.message.tool_calls,
      },
      usage: body.usage
        ? {
            prompt_tokens: body.usage.prompt_tokens ?? 0,
            completion_tokens: body.usage.completion_tokens ?? 0,
            total_tokens: body.usage.total_tokens ?? 0,
            // FR-AIO-003: only a real reported price. A JSON `null` (or any non-finite/negative
            // value) is "not reported" — emitting 0 would suppress PostHog's own costing.
            ...(typeof body.usage.cost === 'number' && Number.isFinite(body.usage.cost) && body.usage.cost >= 0
              ? { total_cost: body.usage.cost }
              : {}),
            ...(body.usage.prompt_tokens_details?.cached_tokens !== undefined
              ? { cached_tokens: body.usage.prompt_tokens_details.cached_tokens }
              : {}),
            ...(body.usage.completion_tokens_details?.reasoning_tokens !== undefined
              ? { reasoning_tokens: body.usage.completion_tokens_details.reasoning_tokens }
              : {}),
          }
        : undefined,
      model: body.model,
      // Retry observability (FR-AIO-001): present ONLY when ≥1 attempt failed before this one.
      ...(attempts.length > 0 ? { attempts } : {}),
    };
  }
}
