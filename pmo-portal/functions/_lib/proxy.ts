// Same-origin data API proxy (prototype, issue #3199, ADR-0129 draft). A Cloudflare Pages Function forwards
// /rest/v1/* and /auth/v1/* to ONE upstream taken from an environment binding, so the browser sees its own
// origin: no CORS preflight per distinct read URL. It is a pipe, not a cache and not an authority: the user's
// token is forwarded untouched and the database still decides access (RLS). Realtime and storage are not here.
//
// Written against the web-standard Request/Response so the unit tests run it in Node with no Workers runtime.

export interface ProxyEnv {
  /** The one upstream data API origin, e.g. `https://<project>.supabase.co`. Unset means the proxy is off (503). */
  API_UPSTREAM_ORIGIN?: string;
}

/** Only these path prefixes are forwarded. Anything else is refused, so the function is not an open relay. */
export const ALLOWED_PREFIXES = ['/rest/v1/', '/auth/v1/'] as const;

const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);

/** Request headers the data API needs. An allow-list: cookies, host, cf-* and anything else are never forwarded. */
const FORWARD_REQUEST_HEADERS = [
  'authorization', 'apikey', 'content-type', 'accept', 'accept-profile', 'content-profile', 'prefer', 'range',
  'x-client-info', 'x-supabase-api-version', 'if-none-match', 'if-match',
] as const;

/** RFC 9110 hop-by-hop headers: meaningful for one connection only, so never copied across the proxy. */
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer',
  'transfer-encoding', 'upgrade',
]);

/** Dropped from the upstream answer: cookies would attach to the app origin; CORS headers mean nothing same-origin. */
const DROP_RESPONSE_HEADERS = new Set(['set-cookie', 'set-cookie2']);

const NO_STORE = 'no-store';

function fail(status: number, message: string): Response {
  return new Response(JSON.stringify({ message }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': NO_STORE },
  });
}

/** The configured upstream origin, or null when it is missing or unsafe (not https; http only for a loopback test host). */
export function resolveUpstream(env: ProxyEnv): URL | null {
  const raw = env.API_UPSTREAM_ORIGIN?.trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    const loopback = u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) return null;
    if (u.username || u.password) return null;
    return new URL(u.origin);
  } catch {
    return null;
  }
}

export function forwardedHeaders(request: Request): Headers {
  const out = new Headers();
  for (const name of FORWARD_REQUEST_HEADERS) {
    const v = request.headers.get(name);
    if (v !== null) out.set(name, v);
  }
  // The upstream rate-limits sign-in per client address; without this every user shares the edge's address.
  const client = request.headers.get('cf-connecting-ip');
  if (client) out.set('x-forwarded-for', client);
  return out;
}

export function passedHeaders(upstream: Headers): Headers {
  const out = new Headers();
  upstream.forEach((value, name) => {
    const n = name.toLowerCase();
    if (HOP_BY_HOP.has(n) || DROP_RESPONSE_HEADERS.has(n) || n.startsWith('access-control-')) return;
    out.append(name, value);
  });
  // Never cached anywhere (browser, edge, shared caches): answers depend on the caller's token.
  out.set('cache-control', NO_STORE);
  out.delete('expires');
  out.delete('etag');
  out.delete('last-modified');
  out.set('vary', 'Authorization, apikey');
  return out;
}

export async function handleProxy(
  request: Request,
  env: ProxyEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const upstream = resolveUpstream(env);
  if (!upstream) return fail(503, 'The data API proxy is not configured.');
  if (!ALLOWED_METHODS.has(request.method)) return fail(405, 'Method not allowed.');

  const incoming = new URL(request.url);
  // The target is built from the fixed upstream plus the incoming path and query only. The WHATWG parser already
  // resolves dot segments (also percent-encoded ones), so the prefix check below runs on the resolved path.
  const target = new URL(incoming.pathname + incoming.search, upstream);
  if (target.origin !== upstream.origin || !ALLOWED_PREFIXES.some((p) => target.pathname.startsWith(p))) {
    return fail(404, 'Not found.');
  }
  if (/%2f|%5c/iu.test(incoming.pathname)) return fail(400, 'Bad path.');

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  let res: Response;
  try {
    res = await fetchImpl(target.toString(), {
      method: request.method,
      headers: forwardedHeaders(request),
      body: hasBody ? request.body : undefined,
      // Passed back to the browser as-is, never followed here: a redirect cannot lead the proxy to another host.
      redirect: 'manual',
      // Workers: do not store the answer at the edge, do not reuse one.
      cf: { cacheTtl: 0, cacheEverything: false },
      ...(hasBody ? { duplex: 'half' } : {}),
    } as RequestInit);
  } catch {
    return fail(502, 'The data API could not be reached.');
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: passedHeaders(res.headers) });
}
