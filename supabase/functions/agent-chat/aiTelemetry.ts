import { clampUsageValue, reportedCost } from '../_shared/usage.ts';
import {
  emitAiAttemptFailures, emitAiEval, emitAiGeneration, emitAiSpan, emitAiTrace,
  type AiAction, type AiLink, type AiMessage,
} from '../_shared/posthogAi.ts';
import { emitServerEvent } from '../_shared/posthogServer.ts';
import type { ModelAttempt, ModelClient, ModelMessage, ModelResponse } from '../_shared/modelClient.ts';
import { serverTelemetryEnabled } from '../_shared/posthogServer.ts';
import { evalSampled, isAllowedJudgeModel, runJudge } from './aiJudge.ts';
import { detectMissingTool, isEmptyFindResult, routeTemplate } from './missingTool.ts';
import { CATALOG } from './catalog/catalog.generated.ts';

/**
 * Per-run AI telemetry (#1532 S1). Created once in agentChatHandler, carried on `deps.ai`.
 *
 * Privacy contract (provable, tested both ways):
 *  - Text (prompts, replies, tool I/O) is attached ONLY when the org's `lifecycle_state` is exactly
 *    'demo' AND the user sent the analytics-consent flag. Every other case (live, test, unknown,
 *    lookup error, no consent) sends numbers and codes only: the emitter allowlist drops text keys.
 *  - `$session_id` / `user_id` are attached ONLY with the consent flag.
 *  - The online-eval judge reads text in memory only; PostHog receives booleans.
 * Every emission is fire-and-forget and swallows its own failure (NFR-PHO-REL-001).
 */
export interface AiRunContext {
  runId: string;
  threadId?: string;
  action: AiAction;
  userId: string;
  analytics?: { consent: true; sessionId?: string };
  modelClient: Pick<ModelClient, 'create'>;
  model: string;
  /** S4 (FR-PLN-009): the app route the turn was asked from (`req.context.route`, ADR-0045 §3). Templated
   *  before it is sent — ids never leave the app. */
  route?: string;
  /** S5 (FR-ACG-009, FR-ACG-080): the tool-set mode of the turn; recorded with the catalog version. */
  toolMode?: string;
}

export interface AiRunTelemetry {
  /** Resolves the org's lifecycle once; every emission waits for it (fail closed on error). */
  setOrg(orgId: string, supabase: LifecycleLookup): void;
  setTools(catalog: string[]): void;
  /** `input` = the messages sent to the model (used only on the demo-text path). `resp.attempts`
   *  (FR-AIO-001) emits one textless error generation per failed transport attempt before the
   *  final one — retries read as one trace. */
  generation(resp: { model: string; usage?: ModelResponse['usage']; message?: ModelResponse['message']; attempts?: ModelAttempt[] },
    latencyMs: number, err?: { code: string; status: number }, input?: ModelMessage[]): void;
  span(toolName: string, latencyMs: number, isError: boolean, io?: { input: unknown; output: unknown }): void;
  /** Watches the event stream: question, last answer, tool outcomes (judge input + demo trace text). */
  observe(ev: { type: string; text?: string; payload?: unknown }): void;
  trace(status: 'completed' | 'errored', errorCode?: string): void;
}

export interface LifecycleLookup {
  from(table: string): { select(cols: string): { eq(col: string, val: string): { limit(n: number): PromiseLike<{ data: unknown[] | null; error: unknown }> } } };
}

const MAX_CONTEXT_MESSAGES = 20;
const toText = (m: ModelMessage): AiMessage => ({
  role: m.role,
  content: m.content ?? (m.tool_calls ? `[tool call: ${m.tool_calls.map((t) => t.function.name).join(', ')}]` : ''),
});
const json = (v: unknown): string => { try { return JSON.stringify(v) ?? ''; } catch { return ''; } };

export function createAiRunTelemetry(ctx: AiRunContext): AiRunTelemetry {
  let orgId = '';
  let demo = false;
  let ready: Promise<void> = Promise.resolve();
  let lastGeneration: string | undefined;
  let catalog: string[] = [];
  let lastFindEmpty = false;
  let question = '';
  let answer = '';
  const tools: { name: string; error: boolean }[] = [];
  const startedAt = Date.now();
  const consent = ctx.analytics?.consent === true;
  const link: AiLink | undefined = consent ? { sessionId: ctx.analytics?.sessionId, userId: ctx.userId } : undefined;
  const textOk = () => demo && consent;
  // ponytail: emission errors are swallowed on purpose (never alter the run); the emitters' own
  // strict mode already fails unit tests for an allowlist breach.
  // EdgeRuntime.waitUntil keeps the worker alive past the SSE close (the lookup + the up-to-15s judge run after it).
  const later = (fn: () => Promise<unknown>) => {
    const p = ready.then(fn).then(() => undefined, () => undefined);
    (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
  };

  return {
    setOrg(o, supabase) {
      // No PostHog key (tests, local, unconfigured deploy): stay a no-op, no lookups and no judge spend.
      if (orgId || !serverTelemetryEnabled()) return;
      orgId = o;
      ready = (async () => {
        try {
          const { data, error } = await supabase.from('organizations').select('lifecycle_state').eq('id', orgId).limit(1);
          demo = !error && (data?.[0] as { lifecycle_state?: unknown } | undefined)?.lifecycle_state === 'demo';
        } catch { demo = false; }
      })();
    },
    setTools(c) { catalog = c; },
    generation(resp, latencyMs, err, input) {
      if (!orgId) return;
      const u: Partial<NonNullable<ModelResponse['usage']>> = resp.usage ?? {};
      // FR-AIO-003: cost is reported ONLY when the provider reported it (with the passthrough
      // marker, so PostHog keeps our number instead of recomputing). An absent price is OMITTED,
      // never 0 — PostHog then prices the generation from tokens + its model pricing. A JSON null
      // cost is "not reported", not a reported $0.
      const costUsd = reportedCost(u.total_cost);
      const passthrough = costUsd !== undefined;
      // FR-AIO-001: one textless error generation per failed transport attempt, then the final
      // generation at its 1-based ordinal — all under the same trace id (one trace per run).
      // FR-AIO-002: when EVERY attempt failed, those per-attempt events ARE the terminal record —
      // no phantom (N+1)th zero-latency event with an impossible ordinal.
      const failedAttempts = resp.attempts ?? [];
      const burned = !!err && failedAttempts.length > 0;
      const spanId = crypto.randomUUID();
      // A burned call leaves no final generation to parent a span to (spans only follow a
      // successful round), so a stray span cannot attach to a previous round's generation.
      lastGeneration = burned ? undefined : spanId;
      const attemptBase = {
        traceId: ctx.runId, sessionId: ctx.threadId ?? ctx.runId, model: resp.model,
        action: ctx.action, orgId, catalogVersion: CATALOG.version, toolMode: ctx.toolMode, link,
      };
      later(() => emitAiAttemptFailures('agent-chat', attemptBase, failedAttempts));
      if (burned) return;
      const out = resp.message;
      later(() => emitAiGeneration('agent-chat', {
        ...attemptBase, spanId,
        // A failed call's token counts are unknown — omitted, never zero-claimed (FR-AIO-001).
        inputTokens: err ? undefined : clampUsageValue(u.prompt_tokens),
        outputTokens: err ? undefined : clampUsageValue(u.completion_tokens),
        costUsd, latencySeconds: latencyMs / 1000,
        isError: !!err, httpStatus: err?.status ?? 200,
        // Same rule for the cache/reasoning split: unreported on a failed call, never a zero claim.
        cachedTokens: err ? undefined : clampUsageValue(u.cached_tokens),
        reasoningTokens: err ? undefined : clampUsageValue(u.reasoning_tokens),
        errorCode: err?.code, attempt: failedAttempts.length + 1,
        ...(passthrough ? { costPassthrough: true } : {}),
        text: !err && textOk() && input
          ? {
            input: input.filter((m) => m.role !== 'system').slice(-MAX_CONTEXT_MESSAGES).map(toText),
            output: out ? [toText({ role: 'assistant', content: out.content, tool_calls: out.tool_calls })] : [],
          }
          : undefined,
      }));
    },
    span(toolName, latencyMs, isError, io) {
      if (!orgId) return;
      const parentId = lastGeneration;
      later(() => emitAiSpan('agent-chat', {
        traceId: ctx.runId, spanId: crypto.randomUUID(), parentId, name: toolName, latencySeconds: latencyMs / 1000,
        isError, orgId, link,
        text: textOk() && io ? { input: json(io.input), output: json(io.output) } : undefined,
      }));
    },
    observe(ev) {
      if (ev.type === 'user' && ev.text) question = ev.text;
      else if (ev.type === 'assistant' && ev.text) answer = ev.text;
      else if (ev.type === 'tool') {
        const p = ev.payload as { name?: string; result?: unknown } | undefined;
        if (p?.name === 'find') lastFindEmpty = isEmptyFindResult(p.result);
        if (p?.name) tools.push({ name: p.name, error: !!p.result && typeof p.result === 'object' && 'error' in (p.result as object) });
      }
    },
    trace(status, errorCode) {
      if (!orgId) return;
      later(() => emitAiTrace('agent-chat', {
        traceId: ctx.runId, sessionId: ctx.threadId ?? ctx.runId, latencySeconds: (Date.now() - startedAt) / 1000,
        isError: status === 'errored', errorCode, orgId, action: ctx.action, link,
        catalogVersion: CATALOG.version, toolMode: ctx.toolMode,
        text: textOk() ? { input: question, output: answer } : undefined,
      }));
      // S4 (FR-PLN-009 / AC-PLN-007): the assistant answered that it has no tool for the request.
      // Emitted here — trace() runs exactly once per run, on the terminal status — so one run can never
      // produce two signals. Only a COMPLETED answer counts (a partial draft is not an answer), and the
      // payload carries the org, the templated route and a coarse module guess: no answer or question
      // text, and the SERVER_EVENT_ALLOWLIST entry for this event has no text key at all.
      const missing = status === 'completed' ? detectMissingTool({ question, answer, findMissed: lastFindEmpty }) : null;
      if (missing) {
        const route = routeTemplate(ctx.route);
        later(() => emitServerEvent('agent_missing_tool', 'agent-chat', {
          org_id: orgId,
          ...(route ? { route } : {}),
          module: missing.module,
          source: missing.source,
          ...(consent ? { $session_id: ctx.analytics?.sessionId, user_id: ctx.userId } : {}),
        }));
      }
      if (status !== 'completed' || !isAllowedJudgeModel(ctx.model)) return;
      later(async () => {
        if (!answer || !question || !evalSampled(ctx.runId, demo)) return;
        const t = Date.now();
        const res = await runJudge(ctx.modelClient, ctx.model, { question, answer, tools, catalog });
        if (!res) return;
        const base = { traceId: ctx.runId, sessionId: ctx.threadId ?? ctx.runId, orgId, link };
        const u: Partial<NonNullable<ModelResponse['usage']>> = res.usage ?? {};
        // The judge's own spend (never text): lets the cost tiles match the provider bill. Same
        // FR-AIO-003 cost rule: absent provider price ⇒ omitted (PostHog computes), reported ⇒
        // passthrough. The judge makes one noFallback call; its retries are not surfaced.
        const judgeCost = reportedCost(u.total_cost);
        await emitAiGeneration('agent-chat', {
          ...base, spanId: crypto.randomUUID(), model: res.model,
          inputTokens: clampUsageValue(u.prompt_tokens), outputTokens: clampUsageValue(u.completion_tokens),
          costUsd: judgeCost,
          ...(judgeCost !== undefined ? { costPassthrough: true } : {}),
          latencySeconds: (Date.now() - t) / 1000,
          isError: false, httpStatus: 200, action: 'eval',
        });
        if (!res.verdict) return;
        const ev = { ...base, judgeModel: res.model, action: ctx.action };
        await Promise.all([
          emitAiEval('agent-chat', { ...ev, name: 'right_tool', pass: res.verdict.right_tool }),
          emitAiEval('agent-chat', { ...ev, name: 'answered_question', pass: res.verdict.answered_question }),
        ]);
      });
    },
  };
}
