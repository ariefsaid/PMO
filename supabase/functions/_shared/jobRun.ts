import { emitServerEvent } from './posthogServer.ts';
import { beginServerRun, type ServerRunTrace } from './serverTelemetry.ts';

export const JOB_NAMES = ['erpnext-sweep', 'clickup-sweep', 'clickup-webhook-worker', 'agent-dispatch', 'telegram-notify', 'odoo-sweep'] as const;
export type JobName = (typeof JOB_NAMES)[number];

export interface JobSummary {
  items: number;
  /** A "200" that skipped all its work (misconfigured): reported as failed with this stable code (FR-PHO-022). */
  failedCode?: string;
  /** Nothing to do by design (no bound org, e.g. standalone, ADR-0094): reported as skipped, never failed. */
  skipped?: boolean;
  orgCount?: number;
  /** Extra COUNT/CODE fields only (each key must be allowlisted on the event): `recovered`,
   *  `reconcile_errors`, `org_error_count` and — since server telemetry (#3307, spec
   *  server-telemetry.spec.md) — `statement_status`, `statement_error_code`,
   *  `statement_hours_since_publish` and the stable-token list `org_error_codes`. Never free text:
   *  the allowlist drops it on the edge and throws under Vitest. */
  extra?: Record<string, string | number | boolean | undefined>;
}
export interface JobRunOptions {
  /** null => not a scheduled run (e.g. a manual maintenance request): emit nothing. */
  summarize?: (body: unknown) => JobSummary | null;
  /** Receives this run's telemetry trace (OTLP log chain + root span, correlated by `run_id`), both as
   *  the handler's second argument and through this callback (for handlers that close over nothing).
   *  Called before the handler runs; a throwing callback is swallowed — telemetry never gates a job. */
  onTrace?: (trace: ServerRunTrace) => void;
}

const EMIT_DEADLINE_MS = 3_000; // ponytail: background ticks may wait this long; shorten if a tick ever runs near the 150 s cap
const CODE = /^[A-Z][A-Z0-9_]{2,40}$/;

/**
 * Wrap a job handler (inside serveWithErrorReporting): emit ONE `job_run` per run, never change the
 * response, rethrow so reportEdgeError still sees a throw. 401 (wrong secret) and OPTIONS are not runs;
 * the absence alert catches a tick that never authenticates.
 *
 * Server telemetry (#3307/#3305): each run also buffers a correlated OTLP log chain (job.start →
 * job.finish) and a root span under ONE id — the trace id, carried on the event as `run_id`. The chain
 * is exported (bounded, fault-swallowing) BEFORE the response returns; a non-run (401/OPTIONS or a
 * maintenance request) aborts the trace so it exports nothing. PostHog down changes neither the
 * response nor the event (NFR-PHO-REL-001).
 */
export function withJobRun(job: JobName, handler: (req: Request, trace: ServerRunTrace) => Response | Promise<Response>, opts: JobRunOptions = {}) {
  const emit = (p: Record<string, unknown>) => emitServerEvent('job_run', job, { job, ...p }, { timeoutMs: EMIT_DEADLINE_MS });
  return async (req: Request): Promise<Response> => {
    // A JobName is always an EdgeFunctionName too (both lists are kept in lockstep).
    const trace: ServerRunTrace = beginServerRun({ fn: job, job });
    if (opts.onTrace) {
      try { opts.onTrace(trace); } catch { /* telemetry must never gate the job */ }
    }
    const t0 = Date.now();
    let res: Response;
    try {
      res = await handler(req, trace);
    } catch (err) {
      await emit({ status: 'failed', error_code: 'UNHANDLED_EXCEPTION', duration_ms: Date.now() - t0, run_id: trace.runId });
      trace.finish({ status: 'failed', errorCode: 'UNHANDLED_EXCEPTION' }, { job, duration_ms: Date.now() - t0 });
      await trace.flush();
      throw err;
    }
    if (req.method === 'OPTIONS' || res.status === 401) {
      trace.abort(); // a wrong secret or a preflight is not a run: nothing is emitted or exported
      return res;
    }
    let body: unknown = null;
    try { body = await res.clone().json(); } catch { /* non-JSON body: counts as no summary */ }
    if (res.status >= 400) {
      const code = (body as { error?: unknown } | null)?.error;
      const errorCode = typeof code === 'string' && CODE.test(code) ? code : `HTTP_${res.status}`;
      await emit({ status: 'failed', error_code: errorCode, duration_ms: Date.now() - t0, run_id: trace.runId });
      trace.finish({ status: 'failed', errorCode }, { job, duration_ms: Date.now() - t0 });
      await trace.flush();
      return res;
    }
    const s = opts.summarize ? opts.summarize(body) : { items: 0 };
    if (s === null) {
      trace.abort(); // a maintenance request is not a scheduled run (same rule as the event's null)
      return res;
    }
    const status = s.failedCode ? 'failed' : s.skipped ? 'skipped' : 'ok';
    const payload = {
      status,
      items_processed: s.items,
      duration_ms: Date.now() - t0,
      run_id: trace.runId,
      ...(s.failedCode ? { error_code: s.failedCode } : {}),
      ...(s.orgCount !== undefined ? { org_count: s.orgCount } : {}),
      ...s.extra,
    };
    await emit(payload);
    const { run_id: _correlated, ...chainAttrs } = payload; // the chain carries its own traceId; run_id would be redundant there
    trace.finish(
      { status, ...(s.failedCode ? { errorCode: s.failedCode } : {}) },
      { job, ...chainAttrs },
    );
    await trace.flush();
    return res;
  };
}
