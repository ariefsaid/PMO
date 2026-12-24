/**
 * checkin-photo-purge — Deno Edge Function: deletes clock-in photos (#3237).
 * Invoked every hour by pg_cron (migration 3093, checkin_photo_purge_tick) with a dedicated bearer secret.
 * Postgres cannot delete a Storage object, so this function does it through the Storage API:
 *   - 'expired': the photo of a check-in decided (or made, when never decided) more than 90 days ago. The path is cleared only after
 *     the object delete succeeded, so a failed delete is tried again on the next run.
 *   - 'orphan': an upload older than 1 day that no check-in uses.
 * Each run takes at most BATCH of each kind. A delete of an object that is already gone succeeds, so a rerun changes nothing.
 */
import { createClient } from '@supabase/supabase-js';
import { logStructuredError } from '../_shared/errorLog.ts';
import { constantTimeBearerEquals } from '../_shared/constantTimeBearerEquals.ts';
import { serveWithErrorReporting } from '../_shared/serveWithErrorReporting.ts';

const BATCH = 100;
const BUCKET = 'checkin-photos';

type Due = { kind: 'expired' | 'orphan'; id: string | null; path: string };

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
    const { data, error } = await serviceClient.rpc('checkin_photos_due', { p_limit: BATCH });
    if (error) throw new Error('list failed');
    let deleted = 0;
    let failed = 0;
    for (const row of (data ?? []) as Due[]) {
      const removed = await serviceClient.storage.from(BUCKET).remove([row.path]);
      if (removed.error) {
        // The path stays, so the next run tries again.
        logStructuredError({ fn: 'checkin-photo-purge', errorCode: 'OBJECT_DELETE_FAILED', contextId: row.id ?? undefined });
        failed++;
        continue;
      }
      if (row.kind === 'expired' && row.id) {
        const cleared = await serviceClient.rpc('checkin_photo_clear', { p_id: row.id, p_path: row.path });
        if (cleared.error) {
          logStructuredError({ fn: 'checkin-photo-purge', errorCode: 'PATH_CLEAR_FAILED', contextId: row.id });
          failed++;
          continue;
        }
      }
      deleted++;
    }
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
