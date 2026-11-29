// Same-origin data API switch (prototype, #3199, ADR-0129 draft). Off by default: with VITE_API_SAME_ORIGIN unset
// the client talks to VITE_SUPABASE_URL exactly as before. When it is 'true', /rest/v1 and /auth/v1 go to this
// page's own origin (served by the Pages Function in functions/), so the browser sends no CORS preflight; every
// other API path (storage, edge functions, realtime) is sent straight to the real API origin as before.

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const PROXIED = ['/rest/v1/', '/auth/v1/'] as const;

export interface ApiTarget {
  /** The base URL handed to the data client. */
  clientUrl: string;
  /** Wraps fetch so non-proxied API paths still reach the real API. Identity when the switch is off. */
  wrapFetch: (base: FetchLike) => FetchLike;
  /** The storage key supabase-js derives from the API host: pinned so a session survives switching on or off. */
  storageKey: string | undefined;
}

export function apiTarget(upstreamUrl: string, sameOrigin: string | undefined, pageOrigin: string | undefined): ApiTarget {
  if (sameOrigin !== 'true' || !pageOrigin) return { clientUrl: upstreamUrl, wrapFetch: (f) => f, storageKey: undefined };
  const upstream = new URL(upstreamUrl);
  const own = new URL(pageOrigin);
  return {
    clientUrl: own.origin,
    storageKey: `sb-${upstream.hostname.split('.')[0]}-auth-token`,
    wrapFetch: (base) => (input, init) => {
      const raw = input instanceof Request ? input.url : String(input);
      let url: URL;
      try { url = new URL(raw); } catch { return base(input, init); }
      if (url.origin !== own.origin || PROXIED.some((p) => url.pathname.startsWith(p))) return base(input, init);
      const direct = new URL(url.pathname + url.search, upstream).toString();
      return base(input instanceof Request ? new Request(direct, input) : direct, init);
    },
  };
}
