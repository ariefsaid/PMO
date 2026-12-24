/**
 * checkin-photo-purge — Deno Edge Function: deletes clock-in photos (#3237).
 * Invoked once a day by pg_cron (migration 3093, checkin_photo_purge_tick) with a dedicated bearer secret.
 * Postgres cannot delete a Storage object, so this function does it through the Storage API, in batches of up to 200 paths with
 * one remove call per batch:
 *   - 'expired': the photo of a check-in decided (or made, when never decided) more than 90 days ago. After the remove call,
 *     checkin_photo_clear clears, in one update, the path of every photo whose object is gone from the bucket. An object that was
 *     already missing is cleared too. A path whose delete failed stays and is tried on the next run.
 *   - 'orphan': an upload older than 1 day that no check-in uses.
 * The run goes on until nothing is due, the time limit is reached, or a batch makes no progress (a failed remove call, or only paths
 * already tried in this run), so a batch that always fails cannot loop. With nothing due it does one read per kind and stops.
 */
import { createClient } from '@supabase/supabase-js';
import { logStructuredError } from '../_shared/errorLog.ts';
import { constantTimeBearerEquals } from '../_shared/constantTimeBearerEquals.ts';
import { serveWithErrorReporting } from '../_shared/serveWithErrorReporting.ts';

const BATCH = 200;
const BUCKET = 'checkin-photos';
const TIME_LIMIT_MS = 100_000;
const KINDS = ['expired', 'orphan'] as const;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export async function handleCheckinPhotoPurgeRequest(req: Request): Promise<Response> {
  const secret = Deno.env.get('CHECKIN_PHOTO_PURGE_SECRET') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  // Fail closed: no dedicated secret configured means nobody can call this.
  if (!secret || !(await constantTimeBearerEquals(authHeader, `Bearer ${secret}`))) {
    return json({ error: 'UNAUTHORIZED' }, 401);
  }
  const serviceClient = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  try {
    const started = Date.now();
    let deleted = 0;
    let failed = 0;
    for (const kind of KINDS) {
      const tried = new Set<string>();
      while (Date.now() - started < TIME_LIMIT_MS) {
        const { data, error } = await serviceClient.rpc('checkin_photos_due', { p_kind: kind, p_limit: BATCH });
        if (error) throw new Error('list failed');
        const paths = ((data ?? []) as { path: string }[]).map((r) => r.path).filter((p) => !tried.has(p));
        if (paths.length === 0) break;
        paths.forEach((p) => tried.add(p));
        const removed = await serviceClient.storage.from(BUCKET).remove(paths);
        if (removed.error) {
          // Nothing is cleared, so every path stays for the next run; the batch would only fail again.
          logStructuredError({ fn: 'checkin-photo-purge', errorCode: 'OBJECT_DELETE_FAILED' });
          failed += paths.length;
          break;
        }
        if (kind === 'expired') {
          const cleared = await serviceClient.rpc('checkin_photo_clear', { p_paths: paths });
          if (cleared.error) {
            logStructuredError({ fn: 'checkin-photo-purge', errorCode: 'PATH_CLEAR_FAILED' });
            failed += paths.length;
            break;
          }
          const n = Number(cleared.data ?? 0);
          deleted += n;
          failed += paths.length - n;
        } else {
          deleted += paths.length;
        }
      }
    }
    // The job's caller does not read the answer, so photos left for the next run are logged.
    if (failed > 0) logStructuredError({ fn: 'checkin-photo-purge', errorCode: 'PHOTOS_NOT_DELETED', contextId: String(failed) });
    return json({ ok: true, deleted, failed });
  } catch (e) {
    logStructuredError({ fn: 'checkin-photo-purge', errorCode: 'PURGE_RUN_FAILED', contextId: e instanceof Error ? e.name : 'unknown' });
    return json({ error: 'RUN_FAILED' }, 500);
  } finally {
    await serviceClient.auth.stopAutoRefresh();
  }
}

if (import.meta.main) {
  serveWithErrorReporting('checkin-photo-purge', handleCheckinPhotoPurgeRequest);
}
