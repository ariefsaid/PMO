/**
 * probeResult.ts — the PURE `probe_run` event contract (#3306, mirrors the
 * `sanitizeServerProps` discipline of supabase/functions/_shared/posthogServer.ts without
 * importing it: that module is Deno-only, this worker runs on Cloudflare).
 *
 * The per-event key allowlist below is the enforcement point: a key not listed is REJECTED
 * (thrown) so a smuggled URL, record id, credential or page text fails loudly at build time
 * instead of silently leaving the worker. Strings are capped; only primitives pass.
 * No URL, query string, email, name, prompt or response can appear in any property.
 */

export type CheckName = 'fe' | 'api' | 'journey' | 'run';

export const PROBE_EVENT = 'probe_run';
/** Synthetic distinct id — no person profile is created (mirrors `edge:<fn>`). */
export const PROBE_DISTINCT_ID = 'probe:availability';

/** The ONLY property keys a `probe_run` event may carry. */
export const PROBE_RUN_PROPERTIES: ReadonlySet<string> = new Set([
  'check',
  'ok',
  'duration_ms',
  'status_code',
  'release',
  'location',
  'error_code',
  'environment',
  'failed_checks',
  'run_id',
]);

const CHECK_NAMES: ReadonlySet<string> = new Set(['fe', 'api', 'journey', 'run']);
/** Stable error codes only (mirrors `_shared/jobRun.ts`'s CODE shape). */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;
const MAX_STRING = 64;

/** One check's raw result. `status_code`/`release`/`error_code` are optional. */
export interface CheckOutcome {
  check: CheckName;
  ok: boolean;
  duration_ms: number;
  status_code?: number;
  /** Version string from the deployed health fn; truncated to 64 chars. */
  release?: string;
  error_code?: string;
}

/** Per-run context attached to every event of one invocation. */
export interface EventContext {
  location: string;
  environment: string;
  /** Opaque random id correlating one invocation's four events (ours, never a record id). */
  run_id: string;
  /** Aggregate events only (`check = "run"`): how many of the three checks failed (0–3). */
  failed_checks?: number;
}

export interface ProbeRunEvent {
  event: string;
  distinct_id: string;
  properties: Record<string, string | number | boolean>;
}

function finiteMs(v: unknown, key: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
    throw new Error(`probe_run: ${key} must be a non-negative finite number`);
  }
  return Math.round(v);
}

/**
 * buildProbeRunEvent — strict by default: an unknown key or unsafe value THROWS (the coding-
 * mistake tripwire). `strict = false` drops instead (kept for parity with the edge emitter's
 * runtime posture; the run path uses the default).
 */
export function buildProbeRunEvent(
  outcome: CheckOutcome,
  ctx: EventContext,
  opts: { strict?: boolean } = {},
): ProbeRunEvent {
  const strict = opts.strict ?? true;
  const dropOrThrow = (what: string): void => {
    if (strict) throw new Error(`probe_run: ${what}`);
  };

  const source: Record<string, unknown> = { ...outcome, ...ctx };
  for (const key of Object.keys(source)) {
    if (!PROBE_RUN_PROPERTIES.has(key)) dropOrThrow(`property not allowlisted: ${key}`);
  }

  const props: Record<string, string | number | boolean> = {
    ok: outcome.ok === true,
    duration_ms: finiteMs(outcome.duration_ms, 'duration_ms'),
    location: String(ctx.location).slice(0, MAX_STRING),
    environment: String(ctx.environment).slice(0, MAX_STRING),
    run_id: String(ctx.run_id).slice(0, MAX_STRING),
  };

  if (!CHECK_NAMES.has(String(outcome.check))) {
    dropOrThrow(`unknown check name: ${String(outcome.check)}`);
  } else {
    props.check = outcome.check;
  }

  if (outcome.status_code !== undefined) {
    const sc = outcome.status_code;
    if (typeof sc !== 'number' || !Number.isInteger(sc) || sc < 100 || sc > 599) {
      dropOrThrow('status_code out of range');
    } else {
      props.status_code = sc;
    }
  }
  if (outcome.release !== undefined) {
    if (typeof outcome.release !== 'string') dropOrThrow('release must be a string');
    else props.release = outcome.release.slice(0, MAX_STRING);
  }
  if (outcome.error_code !== undefined) {
    if (typeof outcome.error_code !== 'string' || !ERROR_CODE.test(outcome.error_code)) {
      dropOrThrow(`error_code is not a stable code: ${String(outcome.error_code).slice(0, 8)}…`);
    } else {
      props.error_code = outcome.error_code;
    }
  }
  if (ctx.failed_checks !== undefined) {
    if (outcome.check !== 'run') {
      dropOrThrow('failed_checks is allowed only on the aggregate (check = run)');
    } else {
      props.failed_checks = finiteMs(ctx.failed_checks, 'failed_checks');
    }
  }

  return {
    event: PROBE_EVENT,
    distinct_id: PROBE_DISTINCT_ID,
    properties: { ...props, $process_person_profile: false },
  };
}

/**
 * buildRunEvents — per-check events plus one aggregate (`check = "run"`), all sharing `run_id`.
 * A builder throw (a contract bug) must not lose the OTHER events: each build is isolated and
 * the failure is reported in the returned `errors`.
 */
export function buildRunEvents(
  outcomes: CheckOutcome[],
  ctx: EventContext,
): { events: ProbeRunEvent[]; errors: string[] } {
  const events: ProbeRunEvent[] = [];
  const errors: string[] = [];
  for (const o of outcomes) {
    try {
      events.push(buildProbeRunEvent(o, ctx));
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  const failedChecks = outcomes.filter((o) => o.check !== 'run' && o.ok !== true).length;
  const aggregate: CheckOutcome = {
    check: 'run',
    ok: failedChecks === 0,
    duration_ms: outcomes
      .filter((o) => o.check !== 'run')
      .reduce((max, o) => Math.max(max, o.duration_ms), 0),
  };
  try {
    events.push(buildProbeRunEvent(aggregate, { ...ctx, failed_checks: failedChecks }));
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }
  return { events, errors };
}
