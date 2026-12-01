/**
 * posthog.ts — ingestion of `probe_run` events into PostHog via the public capture API
 * (POST {host}/i/v0/e/ with the project token — verified https://posthog.com/docs/api/capture).
 * Mirrors the edge emitter's posture: bounded send (3 s), fire-and-forget semantics (a PostHog
 * failure changes no check outcome), failures COUNTED (they drive the independent notification).
 */
import type { ProbeConfig } from './env.ts';
import type { ProbeRunEvent } from './probeResult.ts';
import { fetchBounded, type FetchLike } from './checks.ts';

export const EMIT_DEADLINE_MS = 3_000;

export interface IngestResult {
  sent: number;
  failed: number;
  /** One stable code per failed event: `HTTP_<status>`, `TIMEOUT` or `NETWORK`. */
  failures: string[];
}

/** The wire body for one capture-API call: event envelope + the project api_key. */
export function captureBody(cfg: ProbeConfig, e: ProbeRunEvent): Record<string, unknown> {
  return { api_key: cfg.posthogProjectKey, event: e.event, distinct_id: e.distinct_id, properties: e.properties };
}

/**
 * ingestProbeEvents — sends every event independently (one slow/failed event cannot block the
 * others) and reports the tally. Never throws.
 */
export async function ingestProbeEvents(
  cfg: ProbeConfig,
  events: ProbeRunEvent[],
  fetchImpl: FetchLike,
  deadlineMs = EMIT_DEADLINE_MS,
): Promise<IngestResult> {
  const failures: string[] = [];
  let sent = 0;
  for (const e of events) {
    const url = `${cfg.posthogHost}/i/v0/e/`;
    const { res, err } = await fetchBounded(
      fetchImpl,
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(captureBody(cfg, e)),
      },
      deadlineMs,
    );
    if (err === 'timeout') failures.push('TIMEOUT');
    else if (err === 'network' || !res) failures.push('NETWORK');
    else if (res.status < 200 || res.status > 299) failures.push(`HTTP_${res.status}`);
    else sent += 1;
  }
  return { sent, failed: failures.length, failures };
}
