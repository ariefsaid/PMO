/**
 * clickup-sweep — Deno Edge Function entry point (Slice D, FR-CUA-045/048, AC-CUA-043/044).
 *
 * The reconciliation sweep — the safety net that catches webhook gaps (ADR-0055 §3: webhooks for
 * latency, sweep for truth). Dedicated-sweep-secret-guarded (`verify_jwt = false`; the handler verifies
 * the bearer itself — it MUST equal CLICKUP_SWEEP_SECRET, constant-time), mirroring agent-dispatch's
 * AGENT_DISPATCH_SECRET least-privilege pattern (0082): the caller is the pg_cron job (migration 0092),
 * not a browser JWT, and the dedicated sweep secret can at worst trigger a tick — never grant DB access.
 * The master SUPABASE_SERVICE_ROLE_KEY stays ONLY in this fn's env (used to mint the service client);
 * the cron never sees it (0092 reads clickup_sweep_url + clickup_sweep_secret from Vault, not the
 * master key). Registered-but-idle per the 0048/0082 precedent: the cron helper no-ops until an operator
 * creates those two Vault secrets, so the job fires as a no-op until then.
 *
 * Thin wiring ONLY — the sweep engine (apply via the shared source-mod-guarded applyInboundChange,
 * monotonic watermark advance, unreachable ⇒ no advance) is unit-tested under multiListSweep.test.ts. This
 * file's wiring (`buildSweepDepsLive`) is pinned by liveWiring.test.ts, plus `deno check` + the boot-smoke.
 *
 * Each org's ClickUp token resolves from its own binding (Vault); an org with no binding fails closed.
 */

// Deno-native imports (not in pmo-portal/package.json)
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { constantTimeBearerEquals } from '../_shared/constantTimeBearerEquals.ts';
import {
  runMultiListSweep,
  type MultiListSweepBinding,
  type MultiListSweepDeps,
  type MultiListSweepPerListResult,
} from '../../../pmo-portal/src/lib/adapterSeam/clickup/multiListSweep.ts';
import { ClickUpRateLimiter } from '../../../pmo-portal/src/lib/adapterSeam/clickup/rateLimit.ts';
import { AppError } from '../../../pmo-portal/src/lib/appError.ts';
import { fetchAllPages } from '../../../pmo-portal/src/lib/pagedRead.ts';
import { clickUpRequest } from '../../../pmo-portal/src/lib/adapterSeam/clickup/client.ts';
import { clickUpGetTaskRaw } from '../../../pmo-portal/src/lib/adapterSeam/clickup/reads.ts';
import { checkMissingTasks, refreshMemberMap, MISSING_TASK_BATCH } from '../../../pmo-portal/src/lib/adapterSeam/clickup/sweepChecks.ts';
import { resolveClickUpOrgToken } from '../_shared/clickupOrgSecret.ts';
import { externalConnectEnabled } from '../_shared/externalConnectEnabled.ts';
import {
  CLICKUP_TIER,
  CLICKUP_TASKS_DOMAIN,
  mapsFromBindingConfig,
  createClickUpMirrorCallbacks,
} from '../_shared/clickupMirrorDeps.ts';
import { serveWithErrorReporting } from '../_shared/serveWithErrorReporting.ts';
import { withJobRun, type JobSummary } from '../_shared/jobRun.ts';

/** Wall-clock the invocation may spend READING ClickUp, shared by every org. The edge function is killed at
 *  150 s (see `_shared/jobRun.ts`); the serial applies, archives and watermark writes need the remainder,
 *  so reads stop at 60 s and the List resumes from its keyset cursor next tick. */
export const CLICKUP_SWEEP_READ_BUDGET_MS = 60_000;
export const testSupabaseOptions = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };

// Shared across invocations of this isolate (NFR-CUA-PERF-003). Bulk lane: the sweep yields to any
// in-flight interactive write.
const rateLimiter = new ClickUpRateLimiter();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * SEC-HIGH-1: each bound List gets its OWN watermark cursor row — never a single value shared/merged
 * across every List on the org (the org already has ONE `external_sync_watermarks` row per
 * (org, tier, domain); domain='tasks' stays the webhook's + onboard's org-level key, UNCHANGED). Keyed
 * by a distinct, per-List domain literal so no schema migration is needed and no OTHER caller of
 * `external_sync_watermarks` (webhook, onboard's pull-adopt, the ERPNext sweep) is affected — they
 * never read/write this literal. Confined to this file: `external_refs`/`recordExternalRef` (the
 * task-id -> PMO-record mapping) still uses the plain `CLICKUP_TASKS_DOMAIN` ('tasks'), unaffected.
 */
function listWatermarkDomain(listId: string): string {
  return `${CLICKUP_TASKS_DOMAIN}:list:${listId}`;
}

async function readListWatermark(serviceClient: SupabaseClient, orgId: string, listId: string): Promise<string | null> {
  const { data } = await serviceClient
    .from('external_sync_watermarks')
    .select('watermark_cursor')
    .eq('org_id', orgId)
    .eq('external_tier', CLICKUP_TIER)
    .eq('domain', listWatermarkDomain(listId))
    .maybeSingle();
  return (data as { watermark_cursor: string | null } | null)?.watermark_cursor ?? null;
}

async function advanceListWatermark(serviceClient: SupabaseClient, orgId: string, listId: string, cursor: string): Promise<void> {
  const { error } = await serviceClient.from('external_sync_watermarks').upsert(
    { org_id: orgId, external_tier: CLICKUP_TIER, domain: listWatermarkDomain(listId), watermark_cursor: cursor },
    { onConflict: 'org_id,external_tier,domain' },
  );
  if (error) throw new AppError(error.message, error.code);
}

/**
 * SEC-MEDIUM-6: archive an existing mirror whose ClickUp source task is now archived. `tasks.archived_at`
 * does NOT exist on `dev` yet — it lands with `origin/feat/task-model-fields` migration 0123, which is
 * deliberately NOT merged into this branch (same "no archived_at column" stance as reads.ts's
 * `buildListQuery` docstring). This write is coded AGAINST that column so it activates the moment that
 * migration merges; the untyped `SupabaseClient` here means this is not a compile-time error, only a
 * real-DB one, which no gate in this branch's verify suite exercises (no live e2e). The ONE test that
 * would prove a real round-trip is `.skip`-marked in `archiveMirror.test.ts`, naming this exact
 * dependency — the orchestration layer (`multiListSweep.test.ts`) already proves `archiveMirror` is
 * invoked with the correct `pmoRecordId`, which is everything provable without the column.
 */
export async function archiveMirror(serviceClient: SupabaseClient, orgId: string, pmoRecordId: string): Promise<void> {
  const { error } = await serviceClient
    .from('tasks')
    .update({ archived_at: new Date().toISOString() })
    .eq('org_id', orgId)
    .eq('id', pmoRecordId);
  if (error) throw new AppError(error.message, error.code);
}

/**
 * Mark a bound List's binding unhealthy (item 5, bound-List lifecycle): the List 404'd on read (deleted
 * or moved in ClickUp). Recorded in the binding's own `config` jsonb (no new table/column — the "P4
 * health surface" is org-tier-wide, not per-project-List-granular, so this is the smallest useful
 * per-binding signal). Deliberately does NOT attempt List-move recovery — that is a separate issue.
 * Best-effort: a failure here is logged, never thrown (must not abort the rest of the sweep).
 *
 * SEC-MEDIUM-4: the read-then-merge-then-write here raced a CONCURRENT writer of the SAME `config`
 * jsonb (e.g. `external-connect`'s clickup_actor_id persist on a DIFFERENT table's row, or two sweep
 * ticks overlapping) — the loser's stale merged object silently clobbered the winner's key. Routed
 * through the atomic `merge_external_project_binding_config` RPC (`config = config || patch` in ONE
 * statement) instead of a client-side read-then-write.
 */
async function markBindingUnhealthy(serviceClient: SupabaseClient, orgId: string, listId: string): Promise<void> {
  const { error } = await serviceClient.rpc('merge_external_project_binding_config', {
    p_org_id: orgId,
    p_external_tier: CLICKUP_TIER,
    p_container_id: listId,
    p_patch: {
      unhealthy: true,
      last_error: 'ClickUp List not found (404) — deleted or moved',
      last_error_at: new Date().toISOString(),
    },
  });
  if (error) {
    console.error(`[clickup-sweep] unhealthy-mark merge failed: org=${orgId} list=${listId}`, error);
  }
}

/**
 * The live `runMultiListSweep` dep bag for one org. Exported so the wiring itself is pinned by a test
 * (the pure engine's tests cannot see what this file forgot to pass).
 *
 * The mirror callbacks come from the shared factory (review fix #3) — including the claim-first adopt
 * strategy (an unmapped task's external_refs claim precedes its mirror mint, so a concurrent
 * webhook/sweep adoption leaves exactly ONE mirror row) and the lookups the shared inbound routine
 * needs (current status, mirror project, parent resolution). The multi-List sweep resolves the project
 * PER task (SEC-HIGH-2), so the plain mint is pointed at that project through the canonical record.
 */
export function buildSweepDepsLive(
  serviceClient: SupabaseClient,
  orgId: string,
  token: string,
  bindings: MultiListSweepBinding[],
  readDeadlineAtMs?: number,
): MultiListSweepDeps {
  const mirrorCallbacks = createClickUpMirrorCallbacks({ serviceClient, orgId });
  return {
    bindings,
    readDeadlineAtMs,
    clientDeps: { fetchImpl: fetch, token, rateLimiter },
    readListWatermark: (listId) => readListWatermark(serviceClient, orgId, listId),
    advanceListWatermark: (listId, cursor) => advanceListWatermark(serviceClient, orgId, listId, cursor),
    markListUnhealthy: (listId) => markBindingUnhealthy(serviceClient, orgId, listId),
    resolvePmoRecordId: mirrorCallbacks.resolvePmoRecordId,
    readMirrorSourceMod: mirrorCallbacks.readMirrorSourceMod,
    readMirrorProjectId: mirrorCallbacks.readMirrorProjectId,
    readMirrorStatus: mirrorCallbacks.readMirrorStatus,
    resolveParentPmoId: mirrorCallbacks.resolveParentPmoId,
    updateMirror: mirrorCallbacks.updateMirror,
    mintMirror: (canonical, sourceModMs, projectId) =>
      mirrorCallbacks.mintMirror({ ...canonical, project_id: projectId }, sourceModMs),
    recordExternalRef: mirrorCallbacks.recordExternalRef,
    adoptAtomically: mirrorCallbacks.adoptAtomically,
    archiveMirror: (pmoRecordId) => archiveMirror(serviceClient, orgId, pmoRecordId),
  };
}

/** The member map is rebuilt at most this often per List: one List-members call each, never one per task (#3805). */
export const MEMBER_MAP_REFRESH_MS = 3_600_000;

function missingWatermarkDomain(listId: string): string {
  return `${CLICKUP_TASKS_DOMAIN}:missing:list:${listId}`;
}

/** The next live PMO tasks of one project after a cursor, by PMO id: the ones linked to ClickUp, and how far the read went. */
export async function readLinkedMirrors(serviceClient: SupabaseClient, orgId: string, projectId: string, after: string | null, limit: number): Promise<{ linked: Array<{ pmoId: string; externalId: string }>; lastScanned: string | null }> {
  let q = serviceClient.from('tasks').select('id').eq('org_id', orgId).eq('project_id', projectId).is('archived_at', null).order('id').limit(limit);
  if (after) q = q.gt('id', after);
  const { data: tasks, error } = await q;
  if (error) throw new AppError(error.message, error.code);
  const ids = ((tasks as Array<{ id: string }> | null) ?? []).map((t) => t.id);
  if (ids.length === 0) return { linked: [], lastScanned: null };
  const { data: refs, error: refError } = await serviceClient.from('external_refs').select('pmo_record_id, external_record_id')
    .eq('org_id', orgId).eq('domain', CLICKUP_TASKS_DOMAIN).in('pmo_record_id', ids).limit(ids.length);
  if (refError) throw new AppError(refError.message, refError.code);
  const byPmo = new Map(((refs as Array<{ pmo_record_id: string; external_record_id: string }> | null) ?? []).map((r) => [r.pmo_record_id, r.external_record_id]));
  // A task with no link is not a ClickUp mirror: it is skipped, and the cursor still moves past it.
  return {
    linked: ids.filter((id) => byPmo.has(id)).map((id) => ({ pmoId: id, externalId: byPmo.get(id)! })),
    lastScanned: ids.length === limit ? ids[ids.length - 1]! : null,
  };
}

/** Rebuild one List's member map when it is old; the old map stays on any failure, which is returned for the job record. */
async function refreshBindingMemberMap(
  serviceClient: SupabaseClient, orgId: string, token: string, row: { external_container_id: string; config: unknown }, memberMap: ReturnType<typeof mapsFromBindingConfig>['memberMap'],
): Promise<{ memberMap: typeof memberMap; error?: string }> {
  const cfg = (row.config ?? {}) as { member_map_refreshed_at?: string };
  const last = cfg.member_map_refreshed_at ? Date.parse(cfg.member_map_refreshed_at) : 0;
  if (Number.isFinite(last) && Date.now() - last < MEMBER_MAP_REFRESH_MS) return { memberMap };
  const clientDeps = { fetchImpl: fetch, token, rateLimiter };
  const r = await refreshMemberMap({
    getMembers: async () => (((await clickUpRequest(clientDeps, { method: 'GET', path: `/list/${row.external_container_id}/member` })) as { members?: Array<{ id: number; email?: string }> }).members ?? [])
      .filter((m): m is { id: number; email: string } => typeof m.email === 'string' && m.email.length > 0),
    getProfiles: async () => {
      // Every profile of the org, in pages: a list cut at 1,000 rows would leave later people unmapped.
      return await fetchAllPages<{ id: string; email: string }>((from, to) =>
        serviceClient.from('profiles').select('id, email').eq('org_id', orgId).order('id').range(from, to));
    },
  }, memberMap);
  if (r.error) {
    console.error(`[clickup-sweep] member map refresh failed: org=${orgId} list=${row.external_container_id} detail=${r.error}`);
    return { memberMap, error: r.error };
  }
  const { error } = await serviceClient.rpc('merge_external_project_binding_config', {
    p_org_id: orgId, p_external_tier: CLICKUP_TIER, p_container_id: row.external_container_id,
    p_patch: { ...(r.changed ? { memberMap: r.map } : {}), member_map_refreshed_at: new Date().toISOString(), member_map_unavailable: false },
  });
  if (error) {
    console.error(`[clickup-sweep] member map save failed: org=${orgId} list=${row.external_container_id}`, error);
    return { memberMap: r.map, error: 'member map could not be saved' };
  }
  return { memberMap: r.map };
}

/** Sweep one org: enumerate changes across all its bound Lists (each on its OWN cursor), apply,
 *  archive, advance each List's watermark independently. */
async function sweepOrg(
  serviceClient: SupabaseClient,
  orgId: string,
  token: string,
  readDeadlineAtMs: number,
): Promise<{ applied: number; archived: number; skippedAmbiguous: number; perList: MultiListSweepPerListResult[]; error?: string; memberMapErrors?: string[]; missingChecked?: number; missingArchived?: number; missingUnreadable?: number }> {
  // Load the org's ClickUp bindings (one List per bound project).
  const { data: bindingRows, error: bindingError } = await serviceClient
    .from('external_project_bindings')
    .select('project_id, external_container_id, config')
    .eq('org_id', orgId)
    .eq('external_tier', CLICKUP_TIER)
    .is('disconnected_at', null);
  if (bindingError) throw new AppError(bindingError.message, bindingError.code);
  const rows = (bindingRows as Array<{ project_id: string; external_container_id: string; config: unknown }> | null) ?? [];
  if (rows.length === 0) return { applied: 0, archived: 0, skippedAmbiguous: 0, perList: [] }; // bound to nothing yet

  const memberMapErrors: string[] = [];
  const bindings: MultiListSweepBinding[] = [];
  for (const r of rows) {
    const { statusMap, memberMap } = mapsFromBindingConfig(r.config);
    // A failed refresh keeps the saved map and is reported; it does not stop the sweep.
    const refreshed = await refreshBindingMemberMap(serviceClient, orgId, token, r, memberMap).catch((err) => ({ memberMap, error: err instanceof Error ? err.message : 'member map refresh failed' }));
    if (refreshed.error) memberMapErrors.push(`${r.external_container_id}: ${refreshed.error}`);
    bindings.push({ listId: r.external_container_id, projectId: r.project_id, statusMap, memberMap: refreshed.memberMap });
  }

  try {
    const result = await runMultiListSweep(buildSweepDepsLive(serviceClient, orgId, token, bindings, readDeadlineAtMs));
    // The missing-task check: a bounded batch per List, only while the read budget lasts. A failure here is reported, never swallowed into a good run.
    let missingChecked = 0, missingArchived = 0, missingUnreadable = 0;
    const missingErrors: string[] = [];
    const notFound = new Set(result.perList.filter((p) => p.notFound).map((p) => p.listId));
    for (const b of bindings) {
      if (notFound.has(b.listId) || Date.now() >= readDeadlineAtMs) continue;
      // The changes of this sweep are already applied: a failure here is reported beside them, and the next List still gets its check.
      try {
        const cursor = await readMissingCursor(serviceClient, orgId, b.listId);
        const m = await checkMissingTasks({
          candidates: (after, limit) => readLinkedMirrors(serviceClient, orgId, b.projectId, after, limit),
          getTask: (id) => clickUpGetTaskRaw(id, { fetchImpl: fetch, token, rateLimiter }),
          archive: (pmoId) => archiveMirror(serviceClient, orgId, pmoId),
        }, cursor, MISSING_TASK_BATCH);
        missingChecked += m.checked; missingArchived += m.archived; missingUnreadable += m.unreadable;
        await advanceMissingCursor(serviceClient, orgId, b.listId, m.nextCursor);
      } catch (err) {
        missingErrors.push(`${b.listId}: ${err instanceof Error ? err.message : 'missing-task check failed'}`);
      }
    }
    return { ...result, ...(memberMapErrors.length ? { memberMapErrors } : {}), missingChecked, missingArchived, missingUnreadable, ...(missingErrors.length ? { error: missingErrors.join('; ') } : {}) };
  } catch (err) {
    // AC-CUA-044: an unreachable adapter (or any apply failure) leaves every List's watermark + the
    // read-model untouched (runMultiListSweep throws before advancing). Surface the per-org failure;
    // the next schedule retries.
    const message = err instanceof Error ? err.message : 'sweep failed';
    return { applied: 0, archived: 0, skippedAmbiguous: 0, perList: [], error: message, ...(memberMapErrors.length ? { memberMapErrors } : {}) };
  }
}

async function readMissingCursor(serviceClient: SupabaseClient, orgId: string, listId: string): Promise<string | null> {
  const { data } = await serviceClient.from('external_sync_watermarks').select('watermark_cursor')
    .eq('org_id', orgId).eq('external_tier', CLICKUP_TIER).eq('domain', missingWatermarkDomain(listId)).maybeSingle();
  return (data as { watermark_cursor: string | null } | null)?.watermark_cursor ?? null;
}

async function advanceMissingCursor(serviceClient: SupabaseClient, orgId: string, listId: string, cursor: string | null): Promise<void> {
  const { error } = await serviceClient.from('external_sync_watermarks').upsert(
    { org_id: orgId, external_tier: CLICKUP_TIER, domain: missingWatermarkDomain(listId), watermark_cursor: cursor },
    { onConflict: 'org_id,external_tier,domain' },
  );
  if (error) throw new AppError(error.message, error.code);
}

/** job_run summary (#1532 S3). No ClickUp-bound org is `skipped` (standalone is legitimate, ADR-0094); an org failure fails the run. */
export function summarizeClickupSweep(body: unknown): JobSummary | null {
  const b = body as { orgs?: number; applied?: number; failures?: unknown[]; perOrg?: Array<{ error?: unknown }> } | null;
  if (!b || typeof b.applied !== 'number') return null;
  const orgs = b.orgs ?? 0;
  // An org whose sweep returned `{ error }` is a failure too: sweepOrg reports its error in the result, not by throwing (#3805).
  const failed = (b.failures?.length ?? 0) > 0 || (b.perOrg ?? []).some((p) => p?.error);
  return {
    items: b.applied,
    orgCount: orgs,
    ...(failed ? { failedCode: 'ORG_SWEEP_FAILED' } : orgs === 0 ? { skipped: true } : {}),
  };
}

serveWithErrorReporting('clickup-sweep', withJobRun('clickup-sweep', async (req: Request): Promise<Response> => {
  // ── 1. Authorization: the caller (the pg_cron job) must present the DEDICATED sweep secret (NOT the
  //    master service_role key — least-privilege, mirroring 0082's AGENT_DISPATCH_SECRET). The cron
  //    presents this same secret from the Vault `clickup_sweep_secret`; the master key never crosses
  //    into the DB. ──
  const sweepSecret = Deno.env.get('CLICKUP_SWEEP_SECRET') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!sweepSecret || !(await constantTimeBearerEquals(authHeader, `Bearer ${sweepSecret}`))) {
    return json({ error: 'UNAUTHORIZED' }, 401);
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' } });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  // The master service_role key stays ONLY in this fn's env (used to mint the service client that
  // applies mirror writes). It is NEVER the auth bearer (the dedicated CLICKUP_SWEEP_SECRET is).
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) return json({ error: 'MISCONFIGURED', message: 'missing Supabase configuration' }, 500);

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, testSupabaseOptions);

  // ── 2. Iterate employing orgs via external_domain_ownership (ClickUp tasks tier) → sweep each with its token.
  // FIX-3: Restore legacy discovery (byte-for-byte the origin/dev query) so flag-off/prod works.
  const { data: ownership, error: ownershipError } = await serviceClient
    .from('external_domain_ownership')
    .select('org_id')
    .eq('external_tier', CLICKUP_TIER)
    .eq('domain', CLICKUP_TASKS_DOMAIN);
  if (ownershipError) return json({ error: ownershipError.code ?? 'OWNERSHIP_READ_FAILED', message: ownershipError.message }, 500);
  const orgIds = Array.from(new Set(((ownership as Array<{ org_id: string }> | null) ?? []).map((r) => r.org_id)));

  const readDeadlineAtMs = Date.now() + CLICKUP_SWEEP_READ_BUDGET_MS;
  const perOrg = [];
  const failures = [];
  let totalApplied = 0;
  for (const orgId of orgIds) {
    const { data: clickupSyncOn, error: featureError } = await serviceClient.rpc('service_feature_enabled', {
      p_org_id: orgId,
      p_key: 'clickup_sync',
    });
    if (featureError) {
      failures.push({ orgId, error: 'FEATURE_SWITCH_UNREADABLE' });
      continue;
    }
    if (clickupSyncOn !== true) {
      // Leave the org's task watermarks untouched; the next tick resumes from the same cursor.
      perOrg.push({ orgId, skipped: 'feature-off:clickup_sync' });
      continue;
    }

    // Per-org isolation: a fail-closed token error (bound org whose Vault secret is missing) or a
    // sweep error for ONE org must not abort reconciliation for the OTHERS (no cross-org DoS). Record
    // the failure and continue; the org's watermark simply does not advance and retries next schedule.
    try {
      if (!externalConnectEnabled()) throw new AppError('external integrations are disabled by the operator', 'config-rejected');
      const token = await resolveClickUpOrgToken(serviceClient, orgId);
      const result = await sweepOrg(serviceClient, orgId, token, readDeadlineAtMs);
      totalApplied += result.applied;
      perOrg.push({ orgId, ...result });
      if (result.error) failures.push({ orgId, error: result.error });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[clickup-sweep] org sweep failed: org=${orgId} detail=${message}`);
      failures.push({ orgId, error: message });
    }
  }

  return json({ ok: true, orgs: orgIds.length, applied: totalApplied, perOrg, failures });
}, { summarize: summarizeClickupSweep }));
