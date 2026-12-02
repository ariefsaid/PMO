/**
 * index.ts — Cloudflare Worker entry point for the availability probe (#3306).
 *
 * `scheduled`  — the cron trigger (every 15 minutes, wrangler.toml): one probe per tick.
 * `fetch`      — two static-ish surfaces:
 *                - `GET /__probe/run` — manual drill trigger, guarded by `TRIGGER_SECRET`
 *                  (constant-time compare); 401 always when the secret is unset. Runs the
 *                  IDENTICAL probe path as the cron (what a drill must prove).
 *                - anything else — a plain 200 liveness body for the worker itself.
 *
 * No secret is ever logged or returned: summaries carry status codes and stable codes only.
 * Deploy (owner gate G-E): `npx wrangler deploy` with the secrets from `wrangler.toml`'s
 * documented list — nothing here needs changing for that.
 */

/** Minimal structural types (no dependency on @cloudflare/workers-types). */
interface ScheduledController {
  cron: string;
  scheduledTime: number;
}
interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}
interface WorkerEnv {
  [key: string]: string | undefined;
}

import { runProbe, summarizeForLog, type ProbeSummary } from './run.ts';
import { timingSafeEqualStrings } from './env.ts';

function logSummary(s: ProbeSummary): void {
  // One line per run; codes and counts only — no URL, no env value, no credential.
  console.log(JSON.stringify(summarizeForLog(s)));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export default {
  async scheduled(_controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runProbe(env).then(logSummary, (err: unknown) => {
        // A crash must never be silent, but it must never carry a secret either.
        console.log(JSON.stringify({ event: 'probe_run_summary', crashed: true, message: 'probe run failed' }));
        console.error('probe run failed', err instanceof Error ? err.name : 'unknown');
      }),
    );
  },

  async fetch(req: Request, env: WorkerEnv, _ctx: ExecutionContext): Promise<Response> {
    let pathname = '/';
    try {
      pathname = new URL(req.url).pathname;
    } catch {
      return jsonResponse({ ok: false, error: 'BAD_URL' }, 400);
    }

    if (pathname === '/__probe/run') {
      if (req.method !== 'GET') return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405);
      const secret = env.TRIGGER_SECRET ?? '';
      const expected = secret.length > 0 ? `Bearer ${secret}` : '';
      const presented = req.headers.get('Authorization') ?? '';
      if (expected.length === 0 || !timingSafeEqualStrings(presented, expected)) {
        return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
      }
      const summary = await runProbe(env);
      return jsonResponse(summary);
    }

    return jsonResponse({ ok: true, service: 'pmo-availability-probe' });
  },
};
