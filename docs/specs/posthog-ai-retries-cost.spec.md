# Feature: PostHog AI observability — retries in one trace, explicit cost (feed #1532 S1)

> **Authority:** `docs/specs/posthog-operations.spec.md` § S1 (FR-PHO-001..008, owner rulings
> FR-PHO-090..094) decides the AI event contract, the consent-gated text path and the allowlist
> enforcement; this spec **extends** that contract for the two gaps the overnight round found —
> model-call retries are invisible in a trace, and a missing provider price is silently recorded
> as $0. Where the two specs could be read to disagree, the S1 spec wins. Related: ADR-0050 (the
> prompt/loop this observes — untouched), ADR-0052 (eval harness — not run here: no prompt or
> tool changes), ADR-0096 (operational telemetry vs consent-gated analytics), FR-AUC-001 (the DB
> usage record). The base branch's OTLP seam (`_shared/serverTelemetry.ts`, spec
> `server-telemetry.spec.md`) is **reused, not forked**: `$ai_*` events keep flowing through the
> shared capture-API emitter (`_shared/posthogServer.ts` → `_shared/posthogAi.ts`) exactly as S1
> built them; the OTLP seam stays the logs/traces path for jobs and money pushes.

## Overview

The S1 build (`agent-chat/aiTelemetry.ts`, `_shared/posthogAi.ts`, `scripts/posthog/spec/ai.mjs`)
already emits `$ai_generation` / `$ai_span` / `$ai_trace` / `ai_eval` per run, links feedback via
`run_id` = `$ai_trace_id`, and provisions the `[PMO] AI · Cost & Quality` dashboard. Auditing it
against the slice brief found two honest gaps:

1. **Retries are invisible.** The shared model client (`_shared/openRouterModelClient.ts`)
   retries transient transport failures (network, 429, 5xx; up to `MAX_ATTEMPTS = 3`) before the
   loop ever sees a result, and the telemetry sees only the final outcome: a call that succeeded
   on attempt 2 of 3 is recorded exactly like a clean call, and a call that burned all three
   attempts becomes ONE `UPSTREAM_ERROR` generation with zero latency. Provider-outage pressure —
   the thing the run errors tile is supposed to surface — cannot be told apart from an instant
   model refusal, and no trace shows the wasted time.
2. **A missing price reads as free.** `clampUsageValue(u.total_cost)` maps an absent provider
   cost to `0`, and `$ai_total_cost_usd: 0` is emitted. PostHog can price generations itself
   (verified 2026-12-02: cost is *optional*; when absent PostHog computes it from
   `$ai_input_tokens`/`$ai_output_tokens`, matching `$ai_model` + `$ai_provider` against
   OpenRouter's pricing data first, then its own table —
   https://posthog.com/docs/ai-observability/calculating-costs), but only when the property is
   absent: an explicit `0` suppresses that and every cost tile under-reports silently.

## PostHog facts this build relies on (verified 2026-12-02)

| Fact | Status | Source |
|---|---|---|
| Cost properties on `$ai_generation` are optional; absent cost is auto-calculated from tokens + model pricing (OpenRouter data first) | **Verified** | https://posthog.com/docs/ai-observability/calculating-costs |
| `$ai_cost_passthrough: true` marks a provider-reported cost; PostHog keeps the sent `$ai_total_cost_usd` and leaves input/output costs unset | **Verified** | https://posthog.com/docs/ai-observability/installation/manual-capture (cost properties table) |
| PostHog writes back `$ai_model_cost_used` / `$ai_cost_model_source` (source: `openrouter`/`manual`/`custom`/`passthrough`) so computed-vs-reported is distinguishable in queries | **Verified** | https://posthog.com/docs/ai-observability/calculating-costs § Cost calculation metadata |
| One `$ai_generation` = one model call; error generations carry `$ai_is_error: true` + `$ai_http_status`; `$ai_error` text is what the Errors tab groups on | **Verified** | https://posthog.com/docs/ai-observability/installation/manual-capture, https://posthog.com/docs/ai-observability/errors |
| Feedback attaches to a trace by carrying `$ai_trace_id` on the feedback event | **Verified** | https://posthog.com/docs/ai-observability/collect-user-feedback |
| Whether OpenRouter's `usage.cost` is present for EVERY model slug we serve (deepseek-v4.1-flash-1017 primary + fallbacks) | **Assumed** — the tiles degrade correctly either way (computed when absent); the operator check (AC-PHO-007) reads `$ai_cost_model_source` on live events to confirm | — |

Deliberate non-choices (reversible, recorded here): **no `$ai_error` / `$ai_error_normalized`**
— the Errors tab groups on error *text*, which FR-PHO-004 forbids sending; our stable
`error_code` custom property plus the run-errors tiles are the error surface. **No per-attempt
text even for a consenting demo org** — a retry event mirrors the final call's input anyway, so
text on the final generation alone tells the demo story. **The online-eval judge's own retries
are not surfaced** (single `noFallback` call; only its spend is reported).

## Requirements (EARS)

- **FR-AIO-001** — When a model call resolves after one or more failed transport attempts, the
  system shall emit, under the SAME `$ai_trace_id` as the run: one error `$ai_generation` per
  failed attempt (`attempt` = 1-based ordinal, `$ai_http_status` = the provider's status or absent
  when none, `error_code` = a stable coarse token, `$ai_latency` = that attempt's duration, no
  tokens and no cost), and the final `$ai_generation` with `attempt` = the successful call's
  ordinal. A clean first-try call carries `attempt` = 1 and no error generations.
- **FR-AIO-002** — When every transport attempt of a model call fails, the terminal error
  `$ai_generation` shall carry the same per-attempt records (one error generation per failed
  attempt, ordinals 1..N) so a burned retry budget is visible as wasted calls with their wasted
  latency, never as one instant zero-latency failure. Those per-attempt events ARE the terminal
  record: no additional (N+1)th event is emitted.
- **FR-AIO-003** — When the provider does not report a cost (including a JSON `null` cost), the
  system shall omit `$ai_total_cost_usd` (never emit `0`) so PostHog computes cost from tokens and
  model pricing;
  when the provider does report a cost, the event shall carry `$ai_total_cost_usd` and
  `$ai_cost_passthrough: true`. The database record (`agent_usage.cost`) keeps the FR-AUC-001
  sanctioned default — PostHog is the analysis view, the DB stays the record.
- **FR-AIO-004** — When the compose-view path consumes model calls, the system shall surface its
  two retry kinds: failed transport attempts as FR-AIO-001 error generations under the compose
  trace id, and the consumed validation-repair attempts as `repair_attempts` (count) on the final
  generation. No prompt or spec text on any new event.
- **FR-AIO-005** — The new keys (`attempt`, `repair_attempts`, `$ai_cost_passthrough`) shall be
  accepted ONLY on `$ai_generation` through the server-event allowlist; every other key stays
  dropped on the edge and thrown in tests (FR-PHO-004's enforcement unchanged).
- **FR-AIO-006** — The provisioning script shall add one tile to `[PMO] AI · Cost & Quality`:
  model-call retries per day (`$ai_generation` where `attempt` = 2 — exactly one event per model
  call that entered at least one transport retry, whether it recovered or burned the budget). A
  `attempt > 1` filter would count one call several times, because every failed attempt is its own
  event: a recovered retry matches at 2 (error) and 3 (final), a burned one at 2 and 3.
- **FR-AIO-007** — The changes shall be additive and observational: no migration, no change to
  `agent_usage`/`agent_runs`/RLS, no change to tool behavior, prompt, judge selection or any
  response the client emits; a run with PostHog disabled behaves byte-for-byte as today
  (NFR-PHO-REL-001 posture).

## Acceptance criteria (one owning test each; D = Deno unit, G = CI gate/script, V = Vitest)

- **AC-AIO-001 [D]** *(success — extends AC-PHO-001)* Given a scripted session with two model
  rounds and one successful tool call, when the run completes, then the events are 2 generations
  + 1 span + 1 trace, all `$ai_trace_id` = run id; generations carry the usage tokens and
  `attempt = 1`; the span names the tool with `$ai_is_error = false`; no event carries any text
  key or seeded question text. *Owning test: `agent-chat/aiTelemetry.test.ts`.*
- **AC-AIO-002 [D]** *(tool failure)* Given a tool call whose result carries an error, when the
  span is emitted, then `$ai_is_error = true` with the tool's name as `$ai_span_name`, and no
  event contains the tool's input or output text. *Owning test: `agent-chat/aiTelemetry.test.ts`.*
- **AC-AIO-003 [D]** *(retry)* Given a model client whose transport fails with 429 then succeeds,
  when the generation is emitted, then the trace holds one error generation (`attempt = 1`,
  `error_code = RATE_LIMITED`, `$ai_http_status = 429`) plus the final generation
  (`attempt = 2`), same `$ai_trace_id`, and no error generation carries tokens, cost or text;
  given all attempts failing, the terminal error generation carries one error event per attempt.
  *Owning test: `agent-chat/aiTelemetry.test.ts`.*
- **AC-AIO-004 [D]** *(client seam)* Given the shipped `OpenRouterModelClient` with mocked
  fetch, when a first attempt fails (network / 429 / 5xx) and the next succeeds, then the
  response carries one `attempts` entry per failure (stable code, status when present, latency);
  when all attempts fail, the thrown error carries the same `attempts`; a clean first-try call
  carries no `attempts` at all. *Owning test:
  `_shared/openRouterModelClient.attempts.test.ts`.*
- **AC-AIO-005 [D]** *(missing price)* Given usage without `total_cost`, when the generation is
  emitted, then `$ai_total_cost_usd` and `$ai_cost_passthrough` are absent (not zero) while
  tokens are present; given usage with `total_cost`, both properties are present. *Owning test:
  `_shared/posthogAi.test.ts` + `agent-chat/aiTelemetry.test.ts`.*
- **AC-AIO-006 [D]** *(allowlist)* Given `attempt`, `repair_attempts` and `$ai_cost_passthrough`
  on `$ai_generation`, the allowlist accepts them; a key outside the allowlist is dropped in
  production mode and throws in strict (test) mode. *Owning test: `_shared/posthogAi.test.ts`.*
- **AC-AIO-007 [D/V]** *(compose)* Given a compose whose first transport attempt fails and whose
  spec needed one validation repair, when it succeeds, then the compose events carry the failed
  transport attempt as an error generation and `repair_attempts = 1` on the final generation,
  all under one compose trace id, with no prompt/spec text. *Owning tests:
  `pmo-portal/src/lib/agent/composeSpec.attempts.test.ts` (V, the shared loop) +
  `compose-view/handler.telemetry.test.ts` (D, the shipped handler's emission).*
- **AC-AIO-008 [G]** *(dashboard tile)* Given the provisioning fragments, when the tile/call-site
  gate runs, then the retries tile resolves to the registered `$ai_generation` producer.
  *Owning test: `node scripts/check-dashboard-tiles.mjs`.*
- **AC-AIO-009 [V]** *(feedback link — built in S1, unchanged, re-verified)* Given a thumbs-down,
  when the facade builds `agent_feedback_rated`, then it carries `run_id` and the matching
  `$ai_trace_id`. *Owning test: `pmo-portal/src/lib/analytics/index.agent.test.ts` (AC-PHO-005,
  pre-existing — not modified by this slice).*

## Sensitivity statement

No new text path: the S1 allowText demo-only gate is untouched and none of the new keys is a
text key. Retry and cost fields are numbers, booleans and stable codes. Seeded-leak assertions
(a question string and tool I/O planted in the scripted session) run inside AC-AIO-001/002/003
and AC-AIO-007: the serialized event bodies must not contain them.

## Remaining gates (not this build)

1. **Non-production verification of live events (AC-PHO-007, owner G-B/G-C):** with
   `POSTHOG_PROJECT_KEY` on the functions environment, one tool-calling run must show the trace
   with generations (including any retry events) and `$ai_cost_model_source` on the cost tiles'
   source events — confirming both the computed-cost fallback and the passthrough marker behave
   as documented on OUR model slugs (the one assumed row above).
2. **Dashboard provisioning:** `node scripts/posthog/provision-dashboards.mjs` needs the
   operator's management key (runbook procedure); the retries tile provisions with the same run.
3. **No eval-harness run:** no prompt or tool change is part of this slice (telemetry only), so
   per the brief the local eval path is not exercised.
