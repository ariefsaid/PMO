/**
 * run.ts — one probe invocation (#3306): config → three checks (concurrent, 10 s each) →
 * four `probe_run` events (fe/api/journey + aggregate) → PostHog ingestion → independent
 * notification when a CONFIGURED ingestion fails. Pure dependency injection (fetch/now/uuid)
 * keeps the whole path unit-testable under plain node --test.
 *
 * Posture decisions (spec, reversible choices):
 *  - POSTHOG_PROJECT_KEY unset  => ingestion SKIPPED, no notification (deploy defect, not an outage).
 *  - Ingestion configured but failing => exactly one Telegram attempt per run (if configured).
 *  - Probe identity unset => the journey reports NOT_CONFIGURED and the run continues.
 */
import { parseConfig, journeyConfigured, type ProbeConfig, type ProbeEnv } from './env.ts';
import { checkFrontend, checkApi, runJourney, REQUEST_DEADLINE_MS, type FetchLike } from './checks.ts';
import { buildRunEvents, type CheckOutcome, type ProbeRunEvent } from './probeResult.ts';
import { ingestProbeEvents, type IngestResult } from './posthog.ts';
import { notifyPosthogOutage, type NotifyResult } from './notify.ts';

export interface ProbeDeps {
  fetchImpl?: FetchLike;
  now?: () => number;
  uuid?: () => string;
}

export interface ProbeSummary {
  run_id?: string;
  /** Set when the env failed validation: no checks ran, nothing was sent. */
  configError?: string;
  checks?: CheckOutcome[];
  eventsBuilt?: number;
  buildErrors?: string[];
  ingest?: IngestResult;
  ingestSkipped?: boolean;
  notified?: NotifyResult;
}

const httpFetch: FetchLike = (url, init) => fetch(url, init);

export async function runProbe(env: ProbeEnv, deps: ProbeDeps = {}): Promise<ProbeSummary> {
  const fetchImpl = deps.fetchImpl ?? httpFetch;
  const now = deps.now ?? Date.now;
  const uuid = deps.uuid ?? (() => crypto.randomUUID());

  const parsed = parseConfig(env);
  if (parsed.error || !parsed.config) {
    return { configError: parsed.error ?? 'unknown config error' };
  }
  const cfg: ProbeConfig = parsed.config;
  const runId = uuid();

  const t0 = now();
  const [fe, api, journey] = await Promise.all([
    checkFrontend(cfg, fetchImpl, now, REQUEST_DEADLINE_MS),
    checkApi(cfg, fetchImpl, now, REQUEST_DEADLINE_MS),
    runJourney(cfg, fetchImpl, now, REQUEST_DEADLINE_MS),
  ]);
  const checks: CheckOutcome[] = [fe, api, journey];

  const { events, errors } = buildRunEvents(checks, {
    location: cfg.location,
    environment: cfg.environment,
    run_id: runId,
  });

  const summary: ProbeSummary = {
    run_id: runId,
    checks,
    eventsBuilt: events.length,
    ...(errors.length > 0 ? { buildErrors: errors } : {}),
  };

  if (!cfg.posthogProjectKey) {
    summary.ingestSkipped = true;
    return summary;
  }

  const ingest = await ingestProbeEvents(cfg, events as ProbeRunEvent[], fetchImpl);
  summary.ingest = ingest;

  if (ingest.failed > 0) {
    summary.notified = await notifyPosthogOutage(
      cfg,
      {
        environment: cfg.environment,
        location: cfg.location,
        failed: ingest.failed,
        total: events.length,
        atIso: new Date(t0).toISOString(),
      },
      fetchImpl,
    );
  }
  return summary;
}

/** A log/JSON-safe digest of a summary (no URLs, no credentials — checks carry codes only). */
export function summarizeForLog(s: ProbeSummary): Record<string, unknown> {
  return {
    event: 'probe_run_summary',
    run_id: s.run_id,
    config_error: s.configError,
    checks: s.checks?.map((c) => ({ check: c.check, ok: c.ok, error_code: c.error_code, duration_ms: c.duration_ms })),
    events_built: s.eventsBuilt,
    build_errors: s.buildErrors,
    ingest_sent: s.ingest?.sent,
    ingest_failed: s.ingest?.failed,
    ingest_failures: s.ingest?.failures,
    ingest_skipped: s.ingestSkipped,
    notified: s.notified?.sent === true ? 'sent' : s.notified?.reason,
  };
}
