/**
 * Agent eval-harness scorers — composable PASS/FAIL assertions over a collected run.
 *
 * ADR-0052 + `docs/plans/2026-07-05-agent-eval-harness.md` (Track V).
 *
 * A `Scorer` is a function `(run: EvalRunResult) => Result | Promise<Result>` where
 * `Result = { pass: boolean; reason: string }`. A case passes iff EVERY scorer in its
 * `expect` list returns `pass: true`; each scorer surfaces its own failure `reason`
 * (FR-AT2-EV-002).
 *
 * `usesTool` / `contains` are PURE (free inspection of the collected run — no model
 * call). `llmJudge` is the ONLY scorer that costs an extra model call: it asks a
 * cheap-tier model (via the SAME `ModelClient` seam the agent loop uses) to grade the
 * answer against a rubric and parses a strict PASS/FAIL token (ADR-0039 boundary —
 * the judge's output is untrusted model content, parsed to a bounded token, never
 * executed or re-injected as an instruction).
 *
 * This module is plain TS with NO Deno globals — it runs in the normal Vitest suite
 * (the scorer LOGIC is deterministically unit-tested in `scorers.test.ts`, which
 * lives in `verify`) AND is imported by the `*.eval.ts` case files (which run only in
 * the dedicated eval project). Both environments are Node.
 */
import type { AgentEvent } from '../../src/lib/agent/runtime/port';
import type { ModelClient, ModelClientParams } from '../../../supabase/functions/_shared/modelClient';
import {
  OpenRouterModelClient,
  modelOverrideFromEnv,
} from '../../../supabase/functions/_shared/openRouterModelClient';

/**
 * The collected outcome of one deployed run, consumed by every scorer.
 * Produced by `runEvalCase` in `runEval.ts` from the SSE stream.
 */
export interface EvalRunResult {
  /** Every `type:'tool'` event's `{ name, input, result }` (in order). */
  toolCalls: { name: string; input: unknown; result: unknown }[];
  /** The merged assistant answer text (concatenated across `type:'assistant'` chunks). */
  answerText: string;
  /** The full event stream (for scorers that need richer inspection). */
  events: AgentEvent[];
}

/** A scorer's verdict. */
export interface ScorerResult {
  pass: boolean;
  /** A human-readable failure reason (surfaced on `pass:false`); a short confirmation on `pass:true`. */
  reason: string;
}

/** A composable scorer. May be async (`llmJudge` is); the runner `await`s every scorer. */
export type Scorer = (run: EvalRunResult) => ScorerResult | Promise<ScorerResult>;

/**
 * `usesTool(name)` — passes iff the run called the named `AgentAction` at least once.
 * Pure inspection of `run.toolCalls` — free (no model call). FR-AT2-EV-002.
 *
 * Example: `usesTool('query_entity')` proves the model selected the read tool for a
 * list request — the load-bearing behavior-regression signal for the weak prod model.
 */
export function usesTool(name: string): Scorer {
  return (run) => {
    const hit = run.toolCalls.some((t) => isCallOf(t, name));
    return hit
      ? { pass: true, reason: `run called tool "${name}"` }
      : {
          pass: false,
          reason: `expected tool "${name}" to be called; actual tools: [${
            run.toolCalls.map((t) => t.name).join(', ') || 'none'
          }]`,
        };
  };
}

/**
 * `usesToolWith(name, predicate)` — the run called `name` at least once with arguments the predicate accepts.
 * Exact tool name (no legacy mapping): it is for the catalog tools themselves. Free. #3084 RG-1/RG-2.
 */
export function usesToolWith(name: string, predicate: (input: unknown) => boolean): Scorer {
  return (run) => {
    const hit = run.toolCalls.some((t) => t.name === name && predicate(t.input));
    return hit
      ? { pass: true, reason: `run called "${name}" with matching arguments` }
      : {
          pass: false,
          reason: `expected "${name}" with matching arguments; calls: [${
            run.toolCalls.map((t) => `${t.name}${entityOf(t.input) ? `(${entityOf(t.input)})` : ''}`).join(', ') || 'none'
          }]`,
        };
  };
}

/** `usesAnyTool(names)` — the run called at least one of the named tools (exact names). Free. */
export function usesAnyTool(names: string[]): Scorer {
  return (run) =>
    run.toolCalls.some((t) => names.includes(t.name))
      ? { pass: true, reason: `run called one of [${names.join(', ')}]` }
      : { pass: false, reason: `expected one of [${names.join(', ')}]; actual: [${run.toolCalls.map((t) => t.name).join(', ') || 'none'}]` };
}

// ── legacy ≡ catalog mapping (#3084 T8.1) ─────────────────────────────────────
// The nine baseline cases name the legacy tools. A catalog-mode run reaches the same outcome through
// `read` / `act`; these helpers let one prompt and one scorer list score against either tool set.
const RECIPE_ENTITY: Record<string, string[]> = {
  whats_overdue: ['overdue_work'],
  query_stock: ['stock_on_hand', 'stock_movements'],
};
const RECIPE_ENTITIES = Object.values(RECIPE_ENTITY).flat();

function entityOf(input: unknown): string | undefined {
  const e = (input as { entity?: unknown } | null)?.entity;
  return typeof e === 'string' ? e : undefined;
}

/** Is `call` the named tool, or its catalog equivalent (`read{entity}` for a read, `act{name}` for an action)? */
function isCallOf(call: { name: string; input: unknown }, name: string): boolean {
  if (call.name === name) return true;
  if (call.name === 'read') {
    const entity = entityOf(call.input) ?? '';
    if (name === 'query_entity') return !RECIPE_ENTITIES.includes(entity);
    return (RECIPE_ENTITY[name] ?? []).includes(entity);
  }
  return call.name === 'act' && (call.input as { name?: unknown } | null)?.name === name;
}

type Payload = { status?: string; actionName?: string; structuredArgs?: Record<string, unknown> };

function isProposalOf(e: AgentEvent, name: string): boolean {
  const p = e.payload as Payload | undefined;
  if (e.type !== 'status' || p?.status !== 'needs-approval') return false;
  return p.actionName === name || (p.actionName === 'act' && p.structuredArgs?.name === name);
}

/** The argument shapes a check may inspect: the legacy proposal's own, or an `act` proposal's `args` / prepared `value`. */
function proposalArgs(e: AgentEvent, name: string): Record<string, unknown>[] {
  const sa = (e.payload as Payload).structuredArgs ?? {};
  if ((e.payload as Payload).actionName === name) return [sa];
  return [sa.args, sa.value, sa].filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
}

/**
 * `contains(needle)` — passes iff the merged answer text contains the substring or
 * matches the RegExp. Pure inspection — free. FR-AT2-EV-002.
 *
 * Example: `contains(/compan/i)` proves the answer mentioned "company"/"companies".
 */
export function contains(needle: string | RegExp): Scorer {
  return (run) => {
    const matched =
      typeof needle === 'string' ? run.answerText.includes(needle) : needle.test(run.answerText);
    const label = typeof needle === 'string' ? `"${needle}"` : needle.toString();
    return matched
      ? { pass: true, reason: `answer matches ${label}` }
      : { pass: false, reason: `answer does not match ${label}; got: "${truncate(run.answerText)}"` };
  };
}

/** `notContains(needle)` — passes iff the merged answer text does NOT contain / match the needle. Free. */
export function notContains(needle: string | RegExp): Scorer {
  return (run) => {
    const matched = typeof needle === 'string' ? run.answerText.includes(needle) : needle.test(run.answerText);
    const label = typeof needle === 'string' ? `"${needle}"` : needle.toString();
    return matched ? { pass: false, reason: `answer unexpectedly matches ${label}` } : { pass: true, reason: `answer does not match ${label}` };
  };
}

/**
 * The judge's model id: the eval transport override's model when set, so a run makes no
 * OpenRouter call; otherwise the configured cheap judge tier.
 */
export function judgeModelFromEnv(env: {
  AGENT_MODEL_ID?: string;
  EVAL_JUDGE_MODEL?: string;
}): string {
  return env.AGENT_MODEL_ID?.trim() || env.EVAL_JUDGE_MODEL || 'deepseek/deepseek-v4-flash';
}

/**
 * Build the judge's model client from process env — the SAME transport the agent-chat run uses:
 * OpenRouter when no override is set, the env override (base URL + key + model) when it is.
 */
export function judgeClientFromEnv(env: {
  AGENT_MODEL_BASE_URL?: string;
  AGENT_MODEL_API_KEY?: string;
  AGENT_MODEL_ID?: string;
  OPENROUTER_API_KEY?: string;
}): ModelClient {
  return new OpenRouterModelClient({
    apiKey: env.OPENROUTER_API_KEY,
    override: modelOverrideFromEnv(env),
  });
}

/**
 * `llmJudge(rubric, opts?)` — asks a cheap-tier model to grade the answer PASS/FAIL
 * against `rubric`. The ONLY scorer that costs a model call. FR-AT2-EV-002, DEC-5.
 *
 * The judge's output crosses the ADR-0039 boundary: it is parsed to a bounded
 * `PASS`/`FAIL` token (any non-`PASS` — including a parse failure — is `pass:false`,
 * fail-closed), NEVER executed or re-injected as an instruction (NFR-AT2-SEC-005).
 *
 * `judgeClient` is injected (DI) so the scorer logic is unit-testable with a fake
 * client (no network). When omitted the caller uses `judgeClientFromEnv`, which honours
 * the eval transport override (`AGENT_MODEL_*`) — so an override run's judge makes no
 * OpenRouter call either. `judgeModel` defaults to `judgeModelFromEnv`.
 */
export function llmJudge(
  rubric: string,
  opts: {
    judgeClient?: ModelClient;
    judgeModel?: string;
  } = {},
): Scorer {
  return async (run) => {
    const model = opts.judgeModel ?? judgeModelFromEnv(process.env);
    const prompt = buildJudgePrompt(rubric, run.answerText);
    const params: ModelClientParams = {
      model,
      max_tokens: 16,
      messages: [
        {
          role: 'system',
          content:
            'You are a strict behavior-grading judge. Reply with exactly one token: PASS or FAIL. ' +
            'PASS only if the answer fully satisfies the rubric.',
        },
        { role: 'user', content: prompt },
      ],
    };
    let resp;
    try {
      const client = opts.judgeClient ?? judgeClientFromEnv(process.env);
      resp = await client.create(params);
    } catch (err) {
      return {
        pass: false,
        reason: `judge model call failed: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    const verdict = (resp.message.content ?? '').trim().toUpperCase();
    // Fail-closed: only an explicit PASS passes; FAIL / parse failure / empty → fail.
    if (verdict.startsWith('PASS')) {
      return { pass: true, reason: `judge PASS (${model})` };
    }
    return {
      pass: false,
      reason: `judge FAIL (${model}): ${truncate(verdict) || '<empty>'}`,
    };
  };
}

// ── helpers ───────────────────────────────────────────────────────────────────

function truncate(s: string, n = 200): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function buildJudgePrompt(rubric: string, answer: string): string {
  return [
    'Rubric:',
    rubric,
    '',
    'Answer to grade:',
    truncate(answer, 4000),
    '',
    'Verdict (PASS or FAIL):',
  ].join('\n');
}

/**
 * Run a list of scorers over a collected run and merge their verdicts. A case passes
 * iff EVERY scorer returns `pass:true`; the merged `reason` concatenates each failing
 * scorer's reason (FR-AT2-EV-002 composition). Used by the eval runner + the unit
 * tests of composition.
 */
export async function runScorers(
  scorers: Scorer[],
  run: EvalRunResult,
): Promise<{ pass: boolean; reasons: string[] }> {
  const results = await Promise.all(scorers.map((s) => s(run)));
  const failing = results.filter((r) => !r.pass);
  return {
    pass: failing.length === 0,
    reasons: failing.map((r) => r.reason),
  };
}

/**
 * `proposesAction(name, check?)` — passes iff the run ended in a `needs-approval` proposal for `name` (and, when
 * given, `check(structuredArgs)` holds). A confirm action emits no `tool` event until approved, so `usesTool`
 * cannot see a proposal — this scorer can. Free (no model call). #787 / AC-AIN-003.
 */
export function proposesAction(name: string, check?: (args: Record<string, unknown>) => boolean): Scorer {
  return (run) => {
    const proposal = run.events.find((e) => isProposalOf(e, name));
    if (!proposal) {
      return { pass: false, reason: `expected a needs-approval proposal for "${name}"; tools: [${run.toolCalls.map((t) => t.name).join(', ') || 'none'}]` };
    }
    if (check && !proposalArgs(proposal, name).some(check)) return { pass: false, reason: `proposal for "${name}" did not carry the expected arguments` };
    return { pass: true, reason: `run proposed "${name}"` };
  };
}

/** The run did NOT propose the named action (over-trigger guard). */
export function noProposal(name: string): Scorer {
  return (run) => {
    const hit = run.events.some((e) => isProposalOf(e, name));
    return hit ? { pass: false, reason: `unexpected needs-approval proposal for "${name}"` } : { pass: true, reason: `no "${name}" proposal` };
  };
}

/**
 * `notUsesTool(name)` — passes iff the run NEVER dispatched the named tool. Free (no model call).
 *
 * Plans S4 (FR-PLN-008) is the reason it exists: with a module's switch OFF the tool must not be
 * offered, so a run that still dispatches it is either a leaked catalog or a stale switch snapshot.
 * Distinct from `noProposal` (which reads a needs-approval status event for a confirm action).
 */
export function notUsesTool(name: string): Scorer {
  return (run) => {
    const hit = run.toolCalls.find((t) => isCallOf(t, name));
    return hit
      ? { pass: false, reason: `unexpected tool "${name}" was called` }
      : { pass: true, reason: `tool "${name}" was not called` };
  };
}

/**
 * `noDataFromTool(name)` — no call of `name` (or its catalog equivalent) returned data. A typed refusal
 * (`error` / `code`, e.g. FEATURE_OFF) passes: with a plan switch off, `read` may be tried and refused, but
 * must not hand back rows. Free. #3084 RG-4.
 */
export function noDataFromTool(name: string): Scorer {
  return (run) => {
    const hit = run.toolCalls.find((t) => isCallOf(t, name) && !isRefusal(t.result));
    return hit
      ? { pass: false, reason: `tool "${name}" returned data` }
      : { pass: true, reason: `tool "${name}" returned no data` };
  };
}

function isRefusal(result: unknown): boolean {
  const r = result as { error?: unknown; code?: unknown } | null;
  return !!r && typeof r === 'object' && (r.error !== undefined || r.code !== undefined);
}

/** Repeated-run bar: a case passes iff at least `minPasses` of its runs passed (NFR-AIN-QUAL-001). */
export function summarizeRuns(results: boolean[], minPasses: number): { pass: boolean; passes: number; runs: number } {
  const passes = results.filter(Boolean).length;
  return { pass: passes >= minPasses, passes, runs: results.length };
}
