import { emitServerEvent } from './posthogServer.ts';
import type { EdgeFunctionName } from './errorLog.ts';
import type { ModelAttempt } from './modelClient.ts';

/**
 * Typed AI-trace emitters (#1532 S1). Every property is a number, a boolean or a short code; the
 * ONLY text path is the optional `text` field, which the caller sets solely for a demo org whose
 * user sent the analytics-consent flag (see agent-chat/aiTelemetry.ts). `link` is set only with
 * that same consent flag.
 */
export const AI_PROVIDER = 'openrouter';
/** `eval` = the online-eval judge's own model call (so assistant cost can be filtered from it). */
export type AiAction = 'chat' | 'compose' | 'automation' | 'eval';
export interface AiMessage { role: string; content: string }
/** Consent-gated joins: browser replay session and opaque user id (cost per user). */
export interface AiLink { sessionId?: string; userId?: string }

const linkProps = (l?: AiLink) => ({ $session_id: l?.sessionId, user_id: l?.userId });

export interface AiGenerationProps {
  traceId: string; spanId: string; sessionId?: string; model: string;
  /** Undefined on a failed attempt (FR-AIO-001): an unknown token count is omitted, never zero-claimed. */
  inputTokens: number | undefined; outputTokens: number | undefined; costUsd: number | undefined; latencySeconds: number;
  isError: boolean;
  /** The provider's HTTP status. OPTIONAL (FR-AIO-001): a network failure / timeout has no
   *  provider answer, so the property is omitted — never posed as a synthetic 0. */
  httpStatus?: number;
  action: AiAction; orgId: string;
  cachedTokens?: number; reasoningTokens?: number; errorCode?: string;
  /** Assistant catalog content hash and tool-set mode (FR-ACG-009): codes only, never text. */
  catalogVersion?: string; toolMode?: string;
  /** 1-based transport-attempt ordinal (FR-AIO-001): >1 on a retried call. */
  attempt?: number;
  /** Validation-repair attempts consumed (compose path, FR-AIO-004): count only. */
  repairAttempts?: number;
  /** Set ONLY when the provider itself reported the cost (FR-AIO-003): PostHog then keeps the
   *  sent total and leaves the computed input/output costs unset (manual-capture docs). */
  costPassthrough?: boolean;
  text?: { input?: AiMessage[]; output?: AiMessage[] };
  link?: AiLink;
}
export function emitAiGeneration(fn: EdgeFunctionName, p: AiGenerationProps): Promise<void> {
  return emitServerEvent('$ai_generation', fn, {
    $ai_trace_id: p.traceId, $ai_span_id: p.spanId, $ai_session_id: p.sessionId, $ai_model: p.model,
    $ai_provider: AI_PROVIDER, $ai_input_tokens: p.inputTokens, $ai_output_tokens: p.outputTokens,
    $ai_total_cost_usd: p.costUsd, $ai_latency: p.latencySeconds, $ai_is_error: p.isError,
    $ai_http_status: p.httpStatus, action: p.action, org_id: p.orgId,
    cached_tokens: p.cachedTokens, reasoning_tokens: p.reasoningTokens, error_code: p.errorCode,
    catalog_version: p.catalogVersion, tool_mode: p.toolMode,
    attempt: p.attempt, repair_attempts: p.repairAttempts,
    ...(p.costPassthrough ? { $ai_cost_passthrough: true } : {}),
    $ai_input: p.text?.input, $ai_output_choices: p.text?.output, ...linkProps(p.link),
  }, { allowText: p.text !== undefined });
}

/** The per-run fields every failed-attempt event of a trace shares. */
export interface AiAttemptBase {
  traceId: string; sessionId?: string; model: string; action: AiAction; orgId: string;
  catalogVersion?: string; toolMode?: string; link?: AiLink;
}

/**
 * FR-AIO-001/002: one textless, tokenless, costless error `$ai_generation` per FAILED transport
 * attempt, ordinals 1..N, under the run's trace id. Both call sites (agent-chat's telemetry and
 * the compose handler) go through here so the two cannot drift (and neither can re-introduce a
 * synthetic status or a phantom ordinal).
 */
export function emitAiAttemptFailures(
  fn: EdgeFunctionName,
  base: AiAttemptBase,
  attempts: readonly ModelAttempt[] | undefined,
): Promise<void> {
  return Promise.all((attempts ?? []).map((a, i) => emitAiGeneration(fn, {
    traceId: base.traceId, spanId: crypto.randomUUID(), sessionId: base.sessionId, model: base.model,
    inputTokens: undefined, outputTokens: undefined, costUsd: undefined,
    latencySeconds: a.latencyMs / 1000, isError: true, httpStatus: a.httpStatus,
    action: base.action, orgId: base.orgId, errorCode: a.errorCode, attempt: i + 1,
    catalogVersion: base.catalogVersion, toolMode: base.toolMode, link: base.link,
  }))).then(() => undefined);
}

export interface AiSpanProps {
  traceId: string; spanId: string; parentId?: string; name: string; latencySeconds: number;
  isError: boolean; orgId: string; text?: { input?: string; output?: string }; link?: AiLink;
}
export function emitAiSpan(fn: EdgeFunctionName, p: AiSpanProps): Promise<void> {
  return emitServerEvent('$ai_span', fn, {
    $ai_trace_id: p.traceId, $ai_span_id: p.spanId, $ai_parent_id: p.parentId, $ai_span_name: p.name,
    $ai_latency: p.latencySeconds, $ai_is_error: p.isError, org_id: p.orgId,
    $ai_input_state: p.text?.input, $ai_output_state: p.text?.output, ...linkProps(p.link),
  }, { allowText: p.text !== undefined });
}

export interface AiTraceProps {
  traceId: string; sessionId?: string; latencySeconds: number; isError: boolean; errorCode?: string;
  orgId: string; action?: AiAction; text?: { input?: string; output?: string }; link?: AiLink;
  catalogVersion?: string; toolMode?: string;
}
export function emitAiTrace(fn: EdgeFunctionName, p: AiTraceProps): Promise<void> {
  return emitServerEvent('$ai_trace', fn, {
    $ai_trace_id: p.traceId, $ai_session_id: p.sessionId, $ai_latency: p.latencySeconds,
    $ai_is_error: p.isError, error_code: p.errorCode, org_id: p.orgId, action: p.action,
    catalog_version: p.catalogVersion, tool_mode: p.toolMode,
    $ai_input_state: p.text?.input, $ai_output_state: p.text?.output, ...linkProps(p.link),
  }, { allowText: p.text !== undefined });
}

export interface AiEvalProps {
  traceId: string; sessionId?: string; name: string; pass: boolean; judgeModel: string;
  orgId: string; action?: AiAction; link?: AiLink;
}
export function emitAiEval(fn: EdgeFunctionName, p: AiEvalProps): Promise<void> {
  return emitServerEvent('ai_eval', fn, {
    $ai_trace_id: p.traceId, $ai_session_id: p.sessionId, eval_name: p.name, eval_pass: p.pass,
    judge_model: p.judgeModel, org_id: p.orgId, action: p.action, ...linkProps(p.link),
  });
}
