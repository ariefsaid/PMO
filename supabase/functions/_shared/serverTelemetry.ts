import { fetchBounded } from './fetchWithDeadline.ts';
import { DEPLOY_VERSION } from './version.ts';
import type { EdgeFunctionName } from './errorLog.ts';

/**
 * serverTelemetry — the ONE shared server trace wrapper: structured OTLP logs + spans for scheduled
 * jobs and money outcomes, correlated with the existing PostHog events (`job_run`, `erp_push_outcome`)
 * through ONE id (#1532 S3/S4/S7, #3305; spec docs/specs/server-telemetry.spec.md).
 *
 * Design (spec §Decisions):
 * - One run = one `ServerRunTrace`. `runId` IS the OTLP `traceId` (32-hex): the `job_run` event carries
 *   it as `run_id`, every log record and span carries it as `traceId`, so a run is findable from its
 *   event and vice versa with one string.
 * - No global "current trace": edge isolates serve concurrent requests, so the trace is created per
 *   invocation inside `withJobRun` and handed out explicitly via `onTrace`. No shared mutable state.
 * - OTLP/JSON wire format (proto3-JSON mapping: int64 fields as strings, hex ids). The encoders are
 *   the two pure functions below — swap them for protobuf/the OTel SDK without touching any caller.
 *   ⚑ ASSUMED (not verifiable without the owner's live project): that PostHog accepts OTLP/JSON on
 *   these endpoints; a `200` proves nothing (an unknown token also 200s) — acceptance is a
 *   stored-record check, never an HTTP status.
 * - Privacy: the per-name attribute allowlists below are the enforcement point, mirroring
 *   `posthogServer.ts` — a key not listed is DROPPED on the edge and THROWN under Vitest (strict), so
 *   a smuggled record id/name/amount/prompt fails a test. Strings ≤ 64 chars. Codes, counts,
 *   durations and opaque ids only — never amounts, record contents, emails, names, ERP error text,
 *   URLs, prompts or responses.
 * - Fire-and-forget: the exporter can reject, throw, hang or return any status; `flush()` is bounded,
 *   never rejects and never changes the caller's response (NFR-PHO-REL-001 contract, same as
 *   `emitServerEvent`). Export happens BEFORE the wrapped function returns (flush awaited) and is
 *   additionally registered with `EdgeRuntime.waitUntil` (serverless freeze loses unflushed spans).
 * - No `POSTHOG_PROJECT_KEY` ⇒ pure no-op: no fetch of any kind.
 */

/** Verified 2026-12-02: https://posthog.com/docs/logs/installation and
 *  https://posthog.com/docs/distributed-tracing/installation/nodejs (Bearer = the `phc_` project token,
 *  the same token the events pipeline uses). */
export const OTLP_LOGS_PATH = '/i/v1/logs';
export const OTLP_TRACES_PATH = '/i/v1/traces';

/** OTLP severityNumber: INFO=9, WARN=13, ERROR=17 (opentelemetry-proto LogRecord). */
const SEVERITY_NUMBER = { INFO: 9, WARN: 13, ERROR: 17 } as const;
export type TelemetrySeverity = keyof typeof SEVERITY_NUMBER;

/** SpanKind INTERNAL (opentelemetry-proto SpanKind). */
const SPAN_KIND_INTERNAL = 1;
/** Span STATUS code ERROR (opentelemetry-proto Status); ok spans omit status (UNSET). */
const SPAN_STATUS_ERROR = 2;

const MAX_STRING = 64; // codes, uuids, opaque ids; anything longer is not a code (same bound as posthogServer)
const EXPORT_DEADLINE_MS = 2_000; // bounded like jobRun's EMIT_DEADLINE_MS; never lets a tick run near the 150 s cap
const SCOPE_NAME = 'pmo.serverTelemetry';
const SERVICE_NAME = 'pmo-edge';

/**
 * The ONLY attributes each log name / span name may carry. Root run spans use the `job.finish` set
 * (the same fields the `job_run` event carries — one vocabulary everywhere). Money spans/logs use the
 * `erp_push_outcome` field set. A key outside these sets is dropped (edge) / thrown (strict).
 */
export const SERVER_TELEMETRY_ALLOWLIST: Record<string, ReadonlySet<string>> = {
  'job.start': new Set(['job']),
  'job.finish': new Set(['job', 'status', 'items_processed', 'duration_ms', 'error_code', 'org_count',
    'recovered', 'reconcile_errors', 'org_error_count',
    'statement_status', 'statement_error_code', 'statement_hours_since_publish', 'org_error_codes']),
  'money.push': new Set(['tier', 'domain', 'operation', 'outcome', 'error_code', 'attempt_count',
    'duration_ms', 'outbox_id', 'org_id', 'needs_human']),
};

type TelemetryAttr = string | number | boolean;
type OtlpAttr = { key: string; value: Record<string, string | boolean> };

export interface RunOutcome {
  status: 'ok' | 'failed' | 'skipped';
  errorCode?: string;
}

export interface MoneyOutcomeProps {
  tier: string;
  domain: string;
  operation: string;
  outcome: 'confirmed' | 'failed' | 'quarantined' | 'held';
  errorCode?: string;
  attemptCount?: number;
  durationMs?: number;
  orgId: string;
  outboxId: string;
  needsHuman?: boolean;
}

export interface ServerRunTrace {
  /** The ONE correlation id: the OTLP trace id, the `job_run` event's `run_id`, every record's `traceId`. */
  readonly runId: string;
  /** Buffer one structured log record (allowlist-enforced). Never throws on the edge; throws under strict. */
  log(severity: TelemetrySeverity, name: string, attrs?: Record<string, TelemetryAttr>): void;
  /** Record the money outcome as a completed child span + (non-confirmed) ERROR log, on THIS run's trace. */
  moneyOutcome(props: MoneyOutcomeProps): void;
  /** Buffer the `job.finish` log and close the root span. Exactly once; later calls are ignored. */
  finish(outcome: RunOutcome, attrs?: Record<string, TelemetryAttr>): void;
  /** Drop everything buffered and stop exporting (a 401/OPTIONS is not a run; a maintenance request emits nothing). */
  abort(): void;
  /** Bounded, awaited export of the buffered chain. Resolves always; rejects never. Idempotent. */
  flush(): Promise<void>;
}

export interface ServerRunOptions {
  fn: EdgeFunctionName | 'money-outbox';
  /** Set for a scheduled job: the root span is named `job.<job>`, logs carry `job`. */
  job?: string;
  /** Force strict allowlist enforcement even inside Deno (tests prove the edge would drop, not throw). */
  strict?: boolean;
}

type DenoLike = { env: { get(k: string): string | undefined } };
const denoGlobal = (): (DenoLike & { version?: unknown }) | undefined =>
  (globalThis as { Deno?: DenoLike }).Deno;

function hex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function nano(ms: number): string {
  return `${ms}000000`; // ms → ns: OTLP int64 as a decimal string (proto3 JSON mapping)
}

function sanitizeAttrs(name: string, attrs: Record<string, TelemetryAttr> | undefined, strict: boolean): OtlpAttr[] {
  const allowed = SERVER_TELEMETRY_ALLOWLIST[name];
  const out: OtlpAttr[] = [];
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null) continue;
    if (!allowed?.has(k)) {
      if (strict) throw new Error(`Server telemetry ${name}: attribute not allowlisted: ${k}`);
      continue;
    }
    if (typeof v === 'number' && Number.isFinite(v)) out.push({ key: k, value: { intValue: String(Math.trunc(v)) } });
    else if (typeof v === 'boolean') out.push({ key: k, value: { boolValue: v } });
    else if (typeof v === 'string' && v.length <= MAX_STRING) out.push({ key: k, value: { stringValue: v } });
    else if (strict) throw new Error(`Server telemetry ${name}: unsafe value for ${k}`);
    // non-strict: dropped
  }
  return out;
}

interface BufferedLog {
  timeMs: number;
  severity: TelemetrySeverity;
  name: string;
  spanId: string;
  attrs: OtlpAttr[];
}
interface BufferedSpan {
  name: string;
  spanId: string;
  parentSpanId?: string;
  startMs: number;
  endMs: number;
  failed: boolean;
  attrs: OtlpAttr[];
}

/** Deterministic per-run sample: the first 8 hex chars of the run id decide, so the same run always
 *  gets the same answer and a replayed test is stable. */
export function sampledIn(runId: string, percent: number): boolean {
  if (percent >= 100) return true;
  if (percent <= 0) return false;
  const bucket = parseInt(runId.slice(0, 8), 16) % 100;
  return bucket < percent;
}

function samplePercentFromEnv(): number {
  const raw = denoGlobal()?.env.get('SERVER_TELEMETRY_SAMPLE');
  if (!raw) return 100;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.trunc(n))) : 100;
}

/** Mint the run's ids: a 16-byte trace id (OTLP) that doubles as the human-quoted `run_id`. */
function mintIds(): { runId: string; rootSpanId: string } {
  const trace = crypto.getRandomValues(new Uint8Array(16));
  const span = crypto.getRandomValues(new Uint8Array(8));
  return { runId: hex(trace), rootSpanId: hex(span) };
}

function resourceAttributes(): OtlpAttr[] {
  const environment = denoGlobal()?.env.get('ENVIRONMENT') ?? 'unknown';
  return [
    { key: 'service.name', value: { stringValue: SERVICE_NAME } },
    { key: 'deployment.environment', value: { stringValue: environment } },
    { key: 'release', value: { stringValue: DEPLOY_VERSION } },
  ];
}

/**
 * Begin one run's trace. Buffers a `job.start` INFO record immediately (a crash still leaves its
 * start marker); callers that turn out not to be a run (401 / OPTIONS / maintenance request) call
 * `abort()` so nothing is exported.
 */
export function beginServerRun(opts: ServerRunOptions): ServerRunTrace {
  const { runId, rootSpanId } = mintIds();
  const startMs = Date.now();
  const strict = opts.strict ?? !denoGlobal();
  const logs: BufferedLog[] = [];
  const spans: BufferedSpan[] = [];
  let finished = false;
  let aborted = false;
  let flushed = false;
  let endStatus: RunOutcome['status'] | undefined;

  const push = (severity: TelemetrySeverity, name: string, attrs?: Record<string, TelemetryAttr>) => {
    if (aborted) return;
    logs.push({ timeMs: Date.now(), severity, name, spanId: rootSpanId, attrs: sanitizeAttrs(name, attrs, strict) });
  };

  push('INFO', 'job.start', opts.job === undefined ? undefined : { job: opts.job });

  const rootSpan = (endMs: number, failed: boolean, attrs?: Record<string, TelemetryAttr>): BufferedSpan => ({
    name: opts.job ? `job.${opts.job}` : `fn.${opts.fn}`,
    spanId: rootSpanId,
    startMs,
    endMs,
    failed,
    attrs: sanitizeAttrs('job.finish', attrs, strict),
  });

  return {
    runId,

    log(severity, name, attrs) {
      push(severity, name, attrs);
    },

    moneyOutcome(props) {
      if (aborted) return;
      const endMs = Date.now();
      const attrs: Record<string, TelemetryAttr> = {
        tier: props.tier, domain: props.domain, operation: props.operation, outcome: props.outcome,
        ...(props.errorCode !== undefined ? { error_code: props.errorCode } : {}),
        ...(props.attemptCount !== undefined ? { attempt_count: props.attemptCount } : {}),
        ...(props.durationMs !== undefined ? { duration_ms: props.durationMs } : {}),
        org_id: props.orgId, outbox_id: props.outboxId,
        ...(props.needsHuman !== undefined ? { needs_human: props.needsHuman } : {}),
      };
      spans.push({
        name: 'money.push',
        spanId: hex(crypto.getRandomValues(new Uint8Array(8))),
        parentSpanId: rootSpanId,
        startMs: props.durationMs !== undefined ? Math.max(startMs, endMs - props.durationMs) : endMs,
        endMs,
        failed: props.outcome !== 'confirmed',
        attrs: sanitizeAttrs('money.push', attrs, strict),
      });
      if (props.outcome !== 'confirmed') push('ERROR', 'money.push', attrs);
    },

    finish(outcome, attrs) {
      if (finished || aborted) return;
      finished = true;
      endStatus = outcome.status;
      const failed = outcome.status === 'failed';
      const fullAttrs = {
        ...(opts.job === undefined ? {} : { job: opts.job }),
        status: outcome.status,
        ...(outcome.errorCode !== undefined ? { error_code: outcome.errorCode } : {}),
        ...attrs,
      };
      spans.push(rootSpan(Date.now(), failed, fullAttrs));
      push(failed ? 'ERROR' : 'INFO', 'job.finish', fullAttrs);
    },

    abort() {
      aborted = true;
      logs.length = 0;
      spans.length = 0;
    },

    async flush() {
      if (flushed || aborted) return;
      flushed = true;
      const deno = denoGlobal();
      const key = deno?.env.get('POSTHOG_PROJECT_KEY');
      // Freshness and job_run never depend on sampling; a failed run exports even when sampled out.
      if (!key || (finished && !sampledIn(runId, samplePercentFromEnv()) && endStatus !== 'failed')) return;
      const host = (deno?.env.get('POSTHOG_HOST') || 'https://us.i.posthog.com').replace(/\/$/, '');
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` };
      const resource = { attributes: resourceAttributes() };
      const sends: Array<Promise<unknown>> = [];
      if (logs.length) {
        const body = JSON.stringify({
          resourceLogs: [{
            resource,
            scopeLogs: [{
              scope: { name: SCOPE_NAME },
              logRecords: logs.map((l) => ({
                timeUnixNano: nano(l.timeMs),
                observedTimeUnixNano: nano(l.timeMs),
                severityNumber: SEVERITY_NUMBER[l.severity],
                severityText: l.severity,
                body: { stringValue: l.name },
                traceId: runId,
                spanId: l.spanId,
                attributes: l.attrs,
              })),
            }],
          }],
        });
        sends.push(fetchBounded(undefined, `${host}${OTLP_LOGS_PATH}`, { method: 'POST', headers, body }, EXPORT_DEADLINE_MS));
      }
      if (spans.length) {
        const body = JSON.stringify({
          resourceSpans: [{
            resource,
            scopeSpans: [{
              scope: { name: SCOPE_NAME },
              spans: spans.map((s) => ({
                traceId: runId,
                spanId: s.spanId,
                ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
                name: s.name,
                kind: SPAN_KIND_INTERNAL,
                startTimeUnixNano: nano(s.startMs),
                endTimeUnixNano: nano(s.endMs),
                attributes: s.attrs,
                ...(s.failed ? { status: { code: SPAN_STATUS_ERROR } } : {}),
              })),
            }],
          }],
        });
        sends.push(fetchBounded(undefined, `${host}${OTLP_TRACES_PATH}`, { method: 'POST', headers, body }, EXPORT_DEADLINE_MS));
      }
      if (!sends.length) return;
      // fire-and-forget: exporter faults never reject into the caller (NFR-PHO-REL-001)
      const all = Promise.all(sends.map((p) => p.then(() => undefined, () => undefined)));
      (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(all);
      await all;
    },
  };
}
