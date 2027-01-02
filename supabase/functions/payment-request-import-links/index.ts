/**
 * payment-request-import-links — checks the document links of one import of payment requests (REQ-31).
 *
 * POST { batch_id } from an active Admin of the organisation that holds the batch. One call takes at most 200 addresses that still wait.
 * Answer: { checked, reached, not_reached, remaining }. The client calls again while `remaining` is above zero.
 *
 * An address is opened only when all of this holds: https on the standard port, no user name or password in it, a host that the Admin allowed for
 * the batch (the whole name), and no private or local address behind that name. The request is a HEAD request with no key of PMO. It follows no
 * redirect, because a redirect can lead to a host that nobody allowed. The name lookup and the request end after five seconds each.
 *
 * The outcome is stored as `reached`, or `not_reached` with a reason: host_not_allowed (also for a wrong kind of address), private_address (also for a
 * name that leads nowhere), timeout, or status (any other answer, a redirect or a broken connection). The address itself is never changed.
 */
import { createClient } from '@supabase/supabase-js';
import { verifyCallerJwt, JwtVerifyError, jwksFromUrl, type JwksResolver, bearerToken } from '../../../pmo-portal/src/lib/auth/verifyCallerJwt.ts';
import { hasActiveStanding } from '../_shared/adminOrOperator.ts';
import { isPrivateOrReservedHost } from '../_shared/erpHostGuard.ts';
import type { EdgeFunctionName } from '../_shared/errorLog.ts';
import { fetchWithDeadline, FetchDeadlineError } from '../_shared/fetchWithDeadline.ts';
import { serveWithErrorReporting } from '../_shared/serveWithErrorReporting.ts';

const MAX_LINKS = 200;
const AT_ONCE = 20;
const LIMIT_MS = 5000;
const IDS_PER_UPDATE = 100; // the ids travel in the address of the request, which has a length limit
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

type Outcome = 'reached' | 'host_not_allowed' | 'private_address' | 'timeout' | 'status';

let _jwks: JwksResolver | null = null;
/** Test hook: a local key resolver, so a test starts no background timer. */
export function setTestJwks(resolver: JwksResolver): void {
  _jwks = resolver;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
}
const refuse = (error: string, message: string, status: number): Response => json({ error, message }, status);

async function checkAddress(address: string, allowed: ReadonlySet<string>): Promise<Outcome> {
  if (!URL.canParse(address)) return 'host_not_allowed';
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') return 'host_not_allowed'; // mut:https
  if (!allowed.has(url.hostname)) return 'host_not_allowed'; // mut:allowed
  const lookup = new AbortController();
  const timer = setTimeout(() => lookup.abort(), LIMIT_MS);
  try {
    const isPrivate = await isPrivateOrReservedHost(url.hostname, lookup.signal);
    if (lookup.signal.aborted) return 'timeout';
    if (isPrivate) return 'private_address'; // mut:private
  } finally {
    clearTimeout(timer);
  }
  try {
    const res = await fetchWithDeadline(globalThis.fetch, url, { method: 'HEAD', redirect: 'manual' }, LIMIT_MS);
    await res.body?.cancel();
    return res.ok ? 'reached' : 'status';
  } catch (err) {
    return err instanceof FetchDeadlineError ? 'timeout' : 'status';
  }
}

export async function handlePaymentRequestImportLinksRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return refuse('METHOD_NOT_ALLOWED', 'Use POST', 405);

  const jwt = bearerToken(req.headers.get('Authorization'));
  if (!jwt) return refuse('UNAUTHORIZED', 'Missing Authorization header', 401);
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) return refuse('MISCONFIGURED', 'Server misconfigured', 500);

  let userId: string;
  try {
    _jwks ??= jwksFromUrl(`${supabaseUrl}/auth/v1/.well-known/jwks.json`);
    userId = (await verifyCallerJwt(jwt, _jwks, {
      issuer: Deno.env.get('EDGE_JWT_ISSUER') ?? `${supabaseUrl}/auth/v1`, audience: 'authenticated', algorithms: ['ES256'],
    })).sub;
  } catch (err) {
    return refuse('UNAUTHORIZED', 'Invalid JWT', err instanceof JwtVerifyError ? err.status : 401);
  }

  const db = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  const { data: profile } = await db.from('profiles').select('org_id, role, status').eq('id', userId).single();
  if (!profile || profile.role !== 'Admin' // mut:role
    || !(await hasActiveStanding({ stateClient: db, orgId: profile.org_id, userId, profileStatus: profile.status }))) {
    return refuse('FORBIDDEN', 'An active Admin of the organisation checks the links', 403);
  }

  const body = (await req.json().catch(() => null)) as { batch_id?: unknown } | null;
  const batchId = body?.batch_id;
  if (typeof batchId !== 'string' || !UUID.test(batchId)) return refuse('BAD_REQUEST', 'batch_id is required', 400);

  const { data: batch, error: batchError } = await db.from('payment_request_import_batches').select('allowed_hosts')
    .eq('id', batchId).eq('org_id', profile.org_id).maybeSingle();
  if (batchError) return refuse('READ_FAILED', 'The import could not be read', 500);
  if (!batch) return refuse('NOT_FOUND', 'No such import', 404);

  const { data: links, error: linksError } = await db.from('payment_request_import_links')
    .select('id, url, request:payment_requests!inner(import_batch_id)')
    .eq('org_id', profile.org_id).eq('state', 'pending').eq('request.import_batch_id', batchId).order('id').limit(MAX_LINKS);
  if (linksError) return refuse('READ_FAILED', 'The links could not be read', 500);

  const allowed = new Set((batch.allowed_hosts as string[]).map((h) => h.toLowerCase()));
  const byOutcome = new Map<Outcome, string[]>();
  for (let from = 0; from < links.length; from += AT_ONCE) {
    await Promise.all(links.slice(from, from + AT_ONCE).map(async (link) => {
      const outcome = await checkAddress(link.url, allowed);
      byOutcome.set(outcome, [...(byOutcome.get(outcome) ?? []), link.id]);
    }));
  }

  const checkedAt = new Date().toISOString();
  for (const [outcome, ids] of byOutcome) {
    const patch = outcome === 'reached'
      ? { state: 'reached', reason: null, checked_at: checkedAt } : { state: 'not_reached', reason: outcome, checked_at: checkedAt };
    for (let from = 0; from < ids.length; from += IDS_PER_UPDATE) {
      const { error } = await db.from('payment_request_import_links').update(patch)
        .eq('org_id', profile.org_id).in('id', ids.slice(from, from + IDS_PER_UPDATE));
      if (error) return refuse('WRITE_FAILED', 'The outcome could not be stored', 500);
    }
  }

  const { count, error: countError } = await db.from('payment_request_import_links')
    .select('id, request:payment_requests!inner(import_batch_id)', { count: 'exact', head: true })
    .eq('org_id', profile.org_id).eq('state', 'pending').eq('request.import_batch_id', batchId);
  if (countError) return refuse('READ_FAILED', 'The links could not be read', 500);
  const reached = byOutcome.get('reached')?.length ?? 0;
  return json({ checked: links.length, reached, not_reached: links.length - reached, remaining: count ?? 0 });
}

if (import.meta.main) {
  // The name joins EDGE_FUNCTION_NAMES in _shared/errorLog.ts together with the deployment settings of this function.
  serveWithErrorReporting('payment-request-import-links' as string as EdgeFunctionName, handlePaymentRequestImportLinksRequest);
}
