/**
 * ops-metrics logic — the relay orchestrator (#3304, T-3304-4). Pure-ish core with injected
 * fetch/env so `opsMetrics.test.ts` can drive the REAL handler with a mocked `globalThis.fetch`
 * (house rule: import the shipped handler, mock fetch, no DI in the handler itself).
 *
 * Failure semantics (spec §3): the handler NEVER throws on source/export failure — every failure is
 * a stable RunResult code that the cron tick's next iteration retries, and that `withJobRun` turns
 * into one loud `job_run` failure. Missing series are named in the response body only (they are
 * series names, not secrets, but `job_run`'s allowlist has no slot for them — FR-OMR-004/009).
 * A payload that parses to zero samples is a failed scrape, never an empty export (spec §4-R7).
 */
import { fetchBounded } from '../_shared/fetchWithDeadline.ts';
import { OPS_METRICS_ALLOWLIST, OPS_SERVICE_NAME_DEFAULT } from './allowlist.ts';
import { parsePrometheusText, resolveSeries, type ResolvedValue } from './promText.ts';
import { encodeOtlpMetrics } from './otlpMetrics.ts';

export const SOURCE_PATH = '/customer/v1/privileged/metrics';
export const SCRAPE_DEADLINE_MS = 10_000; // Supabase docs: scrape once per minute; the endpoint emits on request
export const EXPORT_DEADLINE_MS = 5_000; // T-3304-4: bounded export deadline
export const MAX_SOURCE_BYTES = 2_000_000; // FR-OMR-007: hard byte cap on the source body

export type FailedCode = 'SOURCE_AUTH_FAILED' | 'SCRAPE_FAILED' | 'EXPORT_FAILED' | 'MISSING_SERIES';

export type RunResult =
  | { outcome: 'ok'; series: number; points: number }
  | { outcome: 'skipped'; reason: 'relay-unconfigured' }
  | { outcome: 'failed'; code: FailedCode; missing?: string[]; points?: number };
// EXPORT_FAILED may carry `missing` too: a partial resolution that then failed to export reports both.

export interface LogicEnv {
  get(key: string): string | undefined;
}

export interface LogicDeps {
  fetchImpl?: typeof fetch;
  env: LogicEnv;
  now?: () => number;
}

export interface ExportCall { url: string; init: RequestInit }

/** Read a response body with a HARD byte cap on the stream (mirror of _shared/readBodyBounded for a Response). */
export async function readBodyBoundedResponse(res: Response, maxBytes: number): Promise<string | null> {
  if (!res.body) {
    const text = await res.text();
    return new TextEncoder().encode(text).length > maxBytes ? null : text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buf.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(buf);
}

/**
 * One relay pass: scrape the privileged metrics endpoint, resolve the allowlist, export OTLP JSON.
 * Never throws on a source/export failure; config-absence is `skipped` (the relay is off, FR-OMR-006).
 */
export async function runRelay(deps: LogicDeps): Promise<RunResult> {
  const now = deps.now ?? Date.now;
  const projectKey = deps.env.get('POSTHOG_PROJECT_KEY');
  const password = deps.env.get('SUPABASE_METRICS_API_KEY') ?? deps.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const supabaseUrl = deps.env.get('SUPABASE_URL');
  if (!projectKey || !password || !supabaseUrl) return { outcome: 'skipped', reason: 'relay-unconfigured' };

  const serviceName = deps.env.get('OPS_METRICS_SERVICE_NAME') || OPS_SERVICE_NAME_DEFAULT;
  const host = (deps.env.get('POSTHOG_HOST') || 'https://us.i.posthog.com').replace(/\/$/, '');

  // 1. Scrape the source with basic auth (service_role + secret key per Supabase's docs; R3 seam).
  let res: Response;
  try {
    res = await fetchBounded(deps.fetchImpl, `${supabaseUrl}${SOURCE_PATH}`, {
      method: 'GET',
      headers: { Authorization: `Basic ${btoa(`service_role:${password}`)}` },
    }, SCRAPE_DEADLINE_MS);
  } catch {
    return { outcome: 'failed', code: 'SCRAPE_FAILED' };
  }
  if (res.status === 401 || res.status === 403) return { outcome: 'failed', code: 'SOURCE_AUTH_FAILED' };
  if (res.status !== 200) return { outcome: 'failed', code: 'SCRAPE_FAILED' };

  let text: string | null;
  try {
    text = await readBodyBoundedResponse(res, MAX_SOURCE_BYTES);
  } catch {
    return { outcome: 'failed', code: 'SCRAPE_FAILED' };
  }
  if (text === null) return { outcome: 'failed', code: 'SCRAPE_FAILED' }; // over the byte cap

  // 2. Parse + resolve the allowlist (fail loud on missing/ambiguous — never chart a zero).
  // A payload with zero samples at all is a broken endpoint (SCRAPE_FAILED, spec §4-R7); a payload
  // that parses but matches none of the allowlist is MISSING_SERIES naming every absent series.
  let resolved: { values: Map<string, ResolvedValue>; missing: string[]; ambiguous: string[]; totalParsed: number };
  try {
    const parsed = parsePrometheusText(text);
    if (parsed.length === 0) return { outcome: 'failed', code: 'SCRAPE_FAILED' };
    resolved = resolveSeries(parsed, OPS_METRICS_ALLOWLIST);
  } catch {
    return { outcome: 'failed', code: 'SCRAPE_FAILED' }; // unparsable payload
  }
  resolved.ambiguous.forEach((a) => resolved.missing.push(a));

  // 3. Export OTLP JSON to PostHog under the bounded deadline. Failure is loud but not fatal.
  // Partial resolution still exports what arrived (healthy series keep their continuity) while the
  // run fails MISSING_SERIES; with NOTHING resolved there is no export at all (never an empty one).
  let exported = false;
  if (resolved.values.size > 0) {
    const body = encodeOtlpMetrics(resolved.values, { serviceName, scrapedAtMs: now() });
    try {
      const exportRes = await fetchBounded(deps.fetchImpl, `${host}/i/v1/metrics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${projectKey}` },
        body,
      }, EXPORT_DEADLINE_MS);
      if (!exportRes.ok) return { outcome: 'failed', code: 'EXPORT_FAILED', points: resolved.values.size, missing: resolved.missing.length ? resolved.missing : undefined };
      exported = true;
    } catch {
      return { outcome: 'failed', code: 'EXPORT_FAILED', points: resolved.values.size, missing: resolved.missing.length ? resolved.missing : undefined };
    }
  }
  if (resolved.missing.length > 0) {
    return { outcome: 'failed', code: 'MISSING_SERIES', missing: resolved.missing, ...(exported ? { points: resolved.values.size } : {}) };
  }
  return { outcome: 'ok', series: resolved.values.size, points: resolved.values.size };
}
