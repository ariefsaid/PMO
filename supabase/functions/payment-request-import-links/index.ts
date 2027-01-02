/**
 * payment-request-import-links — checks the document links of one import of payment requests (REQ-31).
 *
 * POST { batch_id } from an active Admin of the organisation that holds the batch. One call takes at most 200 addresses that still wait.
 * Answer: { checked, reached, not_reached, remaining }. The client calls again while `remaining` is above zero.
 *
 * An address is opened only when all of this holds: https on the standard port, no user name or password in it, a host that the Admin allowed for
 * the batch (the whole name), and a public address behind that name. One call looks each host up once. Every address of the host must be public, and
 * the connection goes to one of these addresses. The name is not looked up again. What counts as private is the list in _shared/erpHostGuard.ts.
 * The request is a HEAD request with no key of PMO. It follows no redirect. The name lookup and the request end after five seconds each.
 *
 * Without a name lookup in the runtime no name can be checked. The call then answers NO_NAME_LOOKUP (503) and stores no outcome.
 *
 * The outcome is stored as `reached`, or `not_reached` with a reason: host_not_allowed (also for a wrong kind of address), private_address (also for a
 * name that leads nowhere), timeout, or status (any other answer, a redirect or a broken connection). The address itself is never changed.
 */
import { createClient } from '@supabase/supabase-js';
import { verifyCallerJwt, JwtVerifyError, jwksFromUrl, type JwksResolver, bearerToken } from '../../../pmo-portal/src/lib/auth/verifyCallerJwt.ts';
import { hasActiveStanding } from '../_shared/adminOrOperator.ts';
import { isPrivateOrReservedHost } from '../_shared/erpHostGuard.ts';
import { fetchWithDeadline, FetchDeadlineError } from '../_shared/fetchWithDeadline.ts';
import { serveWithErrorReporting } from '../_shared/serveWithErrorReporting.ts';

const MAX_LINKS = 200;
const AT_ONCE = 20;
const LIMIT_MS = 5000;
const MAX_HEAD_LENGTH = 16384;
const IDS_PER_UPDATE = 100; // the ids travel in the address of the request, which has a length limit
/** The links of an import are those of the requests in its rows, also of a request that an earlier import loaded. */
const REQUEST_OF_ROW = 'request:payment_requests!inner(rows:payment_request_import_rows!inner(batch_id))';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

/** Why a host gives no address to connect to. */
type NoAddress = 'private_address' | 'timeout';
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

class NoNameLookup extends Error {}
const NO_LOOKUP_ERRORS = new Set(['NotSupported', 'PermissionDenied', 'NotCapable', 'TypeError']);
const LOCAL_NAME = /(^|\.)(localhost|localdomain|local|internal)$/;

/** Rejects when the signal stops, for a runtime that does not stop the work itself. */
const stopped = (signal: AbortSignal): Promise<never> => new Promise((_, reject) => {
  const stop = () => reject(new DOMException('stopped', 'AbortError'));
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
});

async function lookUp(host: string, type: 'A' | 'AAAA', signal: AbortSignal): Promise<string[]> {
  try {
    return await Promise.race([Deno.resolveDns(host, type, { signal }), stopped(signal)]);
  } catch (err) {
    if (err instanceof Deno.errors.NotFound) return [];
    if (err instanceof Error && NO_LOOKUP_ERRORS.has(err.name)) throw new NoNameLookup(); // mut:nolookup
    throw err;
  }
}

/** The address to connect to for a host: each address of the host is public, or there is none to connect to. */
async function findAddress(hostname: string): Promise<{ address: string } | NoAddress> {
  const host = hostname.replace(/^\[|\]$/g, '');
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), LIMIT_MS);
  try {
    const literal = host.includes(':') || /^\d+(\.\d+){3}$/.test(host);
    if (!literal && LOCAL_NAME.test(host)) return 'private_address'; // mut:local
    const addresses = literal ? [host] : (await Promise.all([lookUp(host, 'A', limit.signal), lookUp(host, 'AAAA', limit.signal)])).flat();
    // isPrivateOrReservedHost gets an address here and never a name, so it makes no lookup of its own.
    const isPrivate = await Promise.all(addresses.map((address) => isPrivateOrReservedHost(address)));
    return addresses.length === 0 || isPrivate.includes(true) ? 'private_address' : { address: addresses[0] }; // mut:private
  } catch (err) {
    if (err instanceof NoNameLookup) throw err;
    return limit.signal.aborted ? 'timeout' : 'private_address';
  } finally {
    clearTimeout(timer);
  }
}

/** A HEAD request over a connection to one checked address. The host of the URL is the name that TLS checks and that the request names. */
const headAt = (address: string): typeof fetch => async (input, init) => {
  const url = new URL(String(input));
  const signal = (init as { signal: AbortSignal }).signal;
  const stop = stopped(signal);
  stop.catch(() => {}); // the races below report it
  let conn: Deno.Conn | undefined;
  const close = () => { try { conn?.close(); } catch { /* it is closed */ } };
  const keep = <T extends Deno.Conn>(opened: Promise<T>): Promise<T> => opened.then((c) => { conn = c; if (signal.aborted) close(); return c; });
  try {
    const plain = await Promise.race([keep(Deno.connect({ hostname: address, port: 443 })), stop]); // mut:pinned
    const secure = await Promise.race([keep(Deno.startTls(plain, { hostname: url.hostname.replace(/^\[|\]$/g, '') })), stop]);
    const request = new TextEncoder().encode(`HEAD ${url.pathname}${url.search} HTTP/1.1\r\nhost: ${url.host}\r\nuser-agent: link-check\r\naccept: */*\r\nconnection: close\r\n\r\n`);
    for (let sent = 0; sent < request.length;) sent += await Promise.race([secure.write(request.subarray(sent)), stop]);
    const decoder = new TextDecoder();
    const buffer = new Uint8Array(4096);
    let answer = '';
    while (answer.length < MAX_HEAD_LENGTH) {
      const size = await Promise.race([secure.read(buffer), stop]);
      if (size === null) break;
      answer = (answer + decoder.decode(buffer.subarray(0, size), { stream: true })).replace(/^(HTTP\/1\.1 1\d\d[^]*?\r\n\r\n)+/, ''); // an early notice is not the answer
      const line = /^HTTP\/1\.[01] ([2-5]\d\d)[^\n]*\n/.exec(answer);
      if (line) return new Response(null, { status: Number(line[1]) });
    }
    throw new TypeError('no answer of HTTP');
  } finally {
    close();
  }
};

async function checkAddress(address: string, allowed: ReadonlySet<string>, found: Map<string, ReturnType<typeof findAddress>>): Promise<Outcome> {
  if (!URL.canParse(address)) return 'host_not_allowed';
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') return 'host_not_allowed'; // mut:https
  if (!allowed.has(url.hostname)) return 'host_not_allowed'; // mut:allowed
  const target = found.get(url.hostname) ?? findAddress(url.hostname);
  found.set(url.hostname, target); // mut:once
  const at = await target;
  if (typeof at === 'string') return at;
  try {
    return (await fetchWithDeadline(headAt(at.address), url, { method: 'HEAD' }, LIMIT_MS)).ok ? 'reached' : 'status';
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
    .select(`id, url, ${REQUEST_OF_ROW}`)
    .eq('org_id', profile.org_id).eq('state', 'pending').eq('request.rows.batch_id', batchId).limit(1, { referencedTable: 'request.rows' })
    .order('id').limit(MAX_LINKS);
  if (linksError) return refuse('READ_FAILED', 'The links could not be read', 500);

  const allowed = new Set((batch.allowed_hosts as string[]).map((h) => h.toLowerCase()));
  const byOutcome = new Map<Outcome, string[]>();
  const found = new Map<string, ReturnType<typeof findAddress>>();
  try {
    for (let from = 0; from < links.length; from += AT_ONCE) {
      await Promise.all(links.slice(from, from + AT_ONCE).map(async (link) => {
        const outcome = await checkAddress(link.url, allowed, found);
        byOutcome.set(outcome, [...(byOutcome.get(outcome) ?? []), link.id]);
      }));
    }
  } catch (err) {
    if (err instanceof NoNameLookup) return refuse('NO_NAME_LOOKUP', 'The server cannot look names up, so no link was checked', 503);
    throw err;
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
    .select(`id, ${REQUEST_OF_ROW}`, { count: 'exact', head: true })
    .eq('org_id', profile.org_id).eq('state', 'pending').eq('request.rows.batch_id', batchId);
  if (countError) return refuse('READ_FAILED', 'The links could not be read', 500);
  const reached = byOutcome.get('reached')?.length ?? 0;
  return json({ checked: links.length, reached, not_reached: links.length - reached, remaining: count ?? 0 });
}

if (import.meta.main) {
  serveWithErrorReporting('payment-request-import-links', handlePaymentRequestImportLinksRequest);
}
