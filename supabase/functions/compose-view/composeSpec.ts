/**
 * composeSpec — extracted compose+repair logic, shared by:
 *   - composeViewHandler (the I5 HTTP edge fn path)
 *   - composeViewAction / runComposeView (the A4 agent-chat path)
 *
 * Pure: all I/O is injected via ComposeSpecDeps. No Deno globals.
 * Importable in Vitest (Node) with the ModelClient mocked (ADR-0039 decision 7).
 *
 * D2/D3: extracts composeSpec() + ComposeSpecError from handler.ts so both callers share
 * exactly one compose+repair path (D-A4-1 — no second weaker path, ADR-0039).
 *
 * Reconciliation #2: CompilerContext = { userId, orgId } (userId needed for $current_user token).
 *
 * Provider swap (docs/specs/agent-model-client.spec.md, FR-MC-019/020):
 *   - ComposeSpecDeps.anthropic (AnthropicLike) → ComposeSpecDeps.modelClient (ModelClient) + model.
 *   - tool_choice forces compose_view via the OpenAI shape (FR-MC-004).
 *   - a failed attempt is fed back as the model's own echoed tool call plus a role:'tool'
 *     validation-error turn (FR-MC-020, as amended for #1538 slice 2).
 */

// Relative imports — no .ts extension; no @-alias (Deno + Node/Vitest both resolve these).
import { compileCompositionSpec } from '../../../pmo-portal/src/lib/viewspec/compiler.ts';
import { ValidationError, ENTITY_WHITELIST, MAX_PANELS_PER_VIEW } from '../../../pmo-portal/src/lib/viewspec/types.ts';
import { registry } from '../../../pmo-portal/src/lib/viewspec/registry.ts';
import { COMPOSITION_SPEC_SCHEMA } from './schema.ts';
import { buildSystemPrompt } from './prompt.ts';
import { reportedCost } from '../_shared/usage.ts';
import type { ModelAttempt, ModelClient, ModelMessage, ModelToolCall } from '../_shared/modelClient.ts';
import type { CompositionSpec } from '../../../pmo-portal/src/lib/viewspec/types.ts';

// ── Constants (shared with handler.ts) ───────────────────────────────────────

/**
 * Maximum number of repair attempts after initial compile failure (AS-OD-001).
 * Default 2 → up to 3 total model calls (initial + 2 repairs).
 */
export const MAX_REPAIR_ATTEMPTS = 2;

// ── Injected interfaces ───────────────────────────────────────────────────────

export interface ComposeSpecDeps {
  /** Vendor-neutral model client — mocked in tests; OpenRouterModelClient in handler/index.ts. */
  modelClient: ModelClient;
  /** Caller user ID — needed for the CompilerContext ($current_user token resolution). */
  userId: string;
  /** Resolved model id for this call (FR-MC-015 / MC-OD-009). */
  model: string;
}

// ── ComposeSpecError ──────────────────────────────────────────────────────────

/**
 * Thrown by composeSpec when the repair loop is exhausted or an upstream model-call error occurs.
 * The handler maps this to 422 (REPAIR_EXHAUSTED) or 502 (UPSTREAM_ERROR).
 */
export class ComposeSpecError extends Error {
  code: 'REPAIR_EXHAUSTED' | 'UPSTREAM_ERROR';
  repairAttempts: number;
  tokensUsed: number;
  /** Provider-reported cost accumulated across every model call consumed by the attempt. */
  providerCost: number;
  /** True when at least one response actually reported a cost (FR-AIO-003); false = no priced response. */
  providerCostReported: boolean;
  validationError?: { code: string; detail?: string };
  /** Failed transport attempts across the compose (FR-AIO-004 retry observability); absent when none. */
  attempts?: ModelAttempt[];
  /** True when the TERMINAL failure burned its own transport retries (`attempts` therefore already
   *  carries one event's worth per attempt): the handler emits no extra terminal generation. */
  transportExhausted: boolean;

  constructor(
    code: 'REPAIR_EXHAUSTED' | 'UPSTREAM_ERROR',
    repairAttempts: number,
    tokensUsed: number,
    providerCost: number,
    validationError?: { code: string; detail?: string },
    attempts?: ModelAttempt[],
    providerCostReported = false,
    transportExhausted = false,
  ) {
    super(`composeSpec failed: ${code}`);
    this.code = code;
    this.repairAttempts = repairAttempts;
    this.tokensUsed = tokensUsed;
    this.providerCost = providerCost;
    this.providerCostReported = providerCostReported;
    this.validationError = validationError;
    this.attempts = attempts;
    this.transportExhausted = transportExhausted;
  }
}

// ── Model call helper ─────────────────────────────────────────────────────────

async function callModel(
  modelClient: ModelClient,
  model: string,
  system: string,
  messages: ModelMessage[],
  recordUsage: (tokensUsed: number, providerCost: number | undefined) => void,
  attemptsSink: ModelAttempt[],
): Promise<{ spec: CompositionSpec; toolCall: ModelToolCall }> {
  let response: Awaited<ReturnType<ModelClient['create']>>;
  try {
    response = await modelClient.create({
      model,
      max_tokens: 4096,
      messages: [{ role: 'system', content: system }, ...messages],
      tools: [
        {
          type: 'function',
          function: {
            name: 'compose_view',
            description: "Author a validated CompositionSpec v1 for the user's natural-language request.",
            parameters: COMPOSITION_SPEC_SCHEMA,
          },
        },
      ],
      tool_choice: { type: 'function', function: { name: 'compose_view' } },
    });
  } catch (err) {
    // FR-AIO-004: collect the failed transport attempts (thrown error carries them) before rethrowing.
    const failed = (err as { attempts?: ModelAttempt[] } | undefined)?.attempts;
    if (failed) attemptsSink.push(...failed);
    throw err;
  }
  if (response.attempts) attemptsSink.push(...response.attempts);

  // FN3R01-005 / THEME-BACK-05: the provider RESOLVED this call, so the tokens are spent —
  // record them BEFORE any tool-call/JSON validation can throw. Otherwise a malformed payload
  // (missing or misnamed tool call, unparsable arguments) consumes provider tokens with no
  // usage row written at all (single call) or drops the last call's usage (multi-call).
  recordUsage(
    (response.usage?.prompt_tokens ?? 0) + (response.usage?.completion_tokens ?? 0),
    // undefined = the provider did not report a price this call (never conflated with a real 0,
    // and a JSON null cost counts as "not reported").
    reportedCost(response.usage?.total_cost),
  );

  const toolCall = response.message.tool_calls?.[0];
  if (!toolCall || toolCall.function.name !== 'compose_view') {
    throw new Error('Model did not return a compose_view tool call');
  }

  return {
    spec: JSON.parse(toolCall.function.arguments) as CompositionSpec,
    toolCall,
  };
}

// ── composeSpec (the shared compose+repair loop) ──────────────────────────────

/**
 * Compose and validate a CompositionSpec from a natural-language prompt.
 *
 * Implements the same tool-forcing + bounded repair loop as the I5 HTTP handler.
 * Called by both composeViewHandler and runComposeView — a single shared path (D-A4-1).
 *
 * Throws ComposeSpecError on exhaustion (REPAIR_EXHAUSTED) or upstream model-call error
 * (UPSTREAM_ERROR).
 *
 * Logging discipline (NFR-CV-SEC-006 / NFR-AS-SEC-004): log only
 * { errorCode, repairAttempts, tokensUsed } — NEVER the prompt text or spec contents.
 */
export async function composeSpec(
  prompt: string,
  orgId: string,
  deps: ComposeSpecDeps,
): Promise<{ spec: CompositionSpec; repairAttempts: number; tokensUsed: number; providerCost?: number; attempts?: ModelAttempt[] }> {
  const { modelClient, userId, model } = deps;

  const system = buildSystemPrompt(
    ENTITY_WHITELIST,
    registry.keys(),
    orgId,
    MAX_PANELS_PER_VIEW,
  );

  const ctx = { userId, orgId };

  const conversationMessages: ModelMessage[] = [
    { role: 'user', content: prompt },
  ];

  let repairAttempts = 0;
  let totalTokensUsed = 0;
  let totalProviderCost = 0;
  // FR-AIO-003: "reported no price", "reported a real 0" and "no priced response at all" are
  // three different facts. The accumulated total is surfaced only when at least one response
  // actually reported a cost; otherwise the PostHog event omits it (the DB row keeps the
  // FR-AUC-001 default 0).
  let providerCostReported = false;
  // Transport attempts across every model call of this compose (FR-AIO-004): the shared client
  // records its failed attempts per call; composeSpec accumulates them so the handler can emit
  // the retry events under this compose's trace id.
  const allAttempts: ModelAttempt[] = [];
  // Accumulate inside the loop the moment each response resolves (see callModel).
  const recordUsage = (tokensUsed: number, providerCost: number | undefined): void => {
    totalTokensUsed += tokensUsed;
    if (providerCost !== undefined) {
      totalProviderCost += providerCost;
      providerCostReported = true;
    }
  };

  try {
    while (true) {
      const { spec, toolCall } = await callModel(modelClient, model, system, conversationMessages, recordUsage, allAttempts);

      try {
        compileCompositionSpec(spec, ctx);
        // Compile succeeded
        return { spec, repairAttempts, tokensUsed: totalTokensUsed,
          providerCost: providerCostReported ? totalProviderCost : undefined,
          ...(allAttempts.length > 0 ? { attempts: allAttempts } : {}) };
      } catch (err) {
        if (!(err instanceof ValidationError)) {
          throw err;
        }

        if (repairAttempts >= MAX_REPAIR_ATTEMPTS) {
          // Logging: only code + repairAttempts, never spec contents (NFR-CV-SEC-006)
          console.error('[compose-view] REPAIR_EXHAUSTED', {
            errorCode: err.code,
            repairAttempts: MAX_REPAIR_ATTEMPTS,
            tokensUsed: totalTokensUsed,
          });
          throw new ComposeSpecError(
            'REPAIR_EXHAUSTED',
            MAX_REPAIR_ATTEMPTS,
            totalTokensUsed,
            totalProviderCost,
            { code: err.code, detail: err.detail },
            allAttempts.length > 0 ? allAttempts : undefined,
            providerCostReported,
          );
        }

        const repairFeedback = err.detail
          ? `Validation failed: ${err.code} — ${err.detail}. Fix and re-emit a valid CompositionSpec.`
          : `Validation failed: ${err.code}. Fix and re-emit a valid CompositionSpec.`;

        // The follow-up call must show the model its own failed tool call plus the matching
        // validation error as the tool result — without the echo, each repair attempt re-derives
        // the same offending properties from scratch and the repair budget burns on repeat
        // failures. OpenAI message sequencing: an assistant tool_calls turn is answered by the
        // role:'tool' turn carrying the same tool_call_id.
        conversationMessages.push({ role: 'assistant', content: null, tool_calls: [toolCall] });
        conversationMessages.push({ role: 'tool', tool_call_id: toolCall.id, content: repairFeedback });

        repairAttempts++;
      }
    }
  } catch (err) {
    if (err instanceof ComposeSpecError) {
      throw err;
    }
    // Upstream model-call error or unexpected error
    console.error('[compose-view] UPSTREAM_ERROR', {
      errorCode: 'UPSTREAM_ERROR',
      repairAttempts,
      tokensUsed: totalTokensUsed,
    });
    // FR-AIO-004: surface EVERY failed transport attempt of the compose, including one consumed by
    // an earlier call that then needed a repair (allAttempts is the accumulator; the throwing
    // error's own attempts are already in it).
    const ownAttempts = (err as { attempts?: ModelAttempt[] } | undefined)?.attempts ?? [];
    throw new ComposeSpecError('UPSTREAM_ERROR', repairAttempts, totalTokensUsed, totalProviderCost,
      undefined, allAttempts.length > 0 ? allAttempts : undefined, providerCostReported,
      ownAttempts.length > 0);
  }
}
