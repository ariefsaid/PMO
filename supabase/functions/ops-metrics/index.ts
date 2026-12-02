/**
 * ops-metrics — Deno Edge Function entry point (#3304): relays the allowlisted Supabase provider
 * series to PostHog Application Metrics on the one-minute pg_cron tick (migration 2955).
 * Thin wiring ONLY — the relay logic lives in logic.ts (pure, unit-tested via the REAL handler).
 *
 * Auth (mirrors telegram-notify / erpnext-sweep): the pg_cron tick presents a DEDICATED
 * `OPS_METRICS_SECRET` (Vault-stored, read by the tick) — least privilege; the master
 * service-role key never lives in the database. Constant-time compare (the sole gate,
 * verify_jwt=false). An anonymous direct POST is rejected 401 and is not a run.
 *
 * Posture: every scrape/export failure is a stable code in a 200 body (a "200 that skipped its
 * work" is `failed` for job_run — FR-PHO-022), so a bad day is visible in the S3 job contract
 * without ever throwing into serveWithErrorReporting. Missing series are named in the BODY only.
 */
import { constantTimeBearerEquals } from '../_shared/constantTimeBearerEquals.ts';
import { serveWithErrorReporting } from '../_shared/serveWithErrorReporting.ts';
import { withJobRun, type JobSummary } from '../_shared/jobRun.ts';
import { runRelay } from './logic.ts';

const denoEnv = { get: (k: string) => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k) };

export async function handleOpsMetricsRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  const secret = denoEnv.get('OPS_METRICS_SECRET') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!secret || !(await constantTimeBearerEquals(authHeader, `Bearer ${secret}`))) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const result = await runRelay({ env: denoEnv });
  if (result.outcome === 'ok') {
    return new Response(JSON.stringify({ status: 'ok', series: result.series, points: result.points }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (result.outcome === 'skipped') {
    return new Response(JSON.stringify({ status: 'skipped', reason: result.reason }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response(JSON.stringify({
    status: 'error',
    code: result.code,
    ...(result.missing?.length ? { missing: result.missing } : {}),
    ...(result.points !== undefined ? { points: result.points } : {}),
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

/** job_run summary (#1532 S3): points exported; skipped when disabled; stable codes on failure (FR-OMR-009). */
export function summarizeOpsMetrics(body: unknown): JobSummary | null {
  const b = body as { status?: string; code?: string; points?: number } | null;
  if (!b || typeof b.status !== 'string') return null;
  if (b.status === 'skipped') return { items: 0, skipped: true };
  if (b.status === 'error') return { items: b.points ?? 0, failedCode: b.code };
  return { items: b.points ?? 0 };
}

export const jobHandler = withJobRun('ops-metrics', handleOpsMetricsRequest, { summarize: summarizeOpsMetrics });

if (import.meta.main) {
  serveWithErrorReporting('ops-metrics', jobHandler);
}
