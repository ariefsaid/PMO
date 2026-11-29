# ADR-0129 — Serve the data API from the app's own origin (DRAFT, prototype measured, not adopted)

- **Status:** Draft (29 Nov 2026). Prototype only: nothing is deployed and no production setting changed.
- **Deciders:** Director, owner. **Issue:** #3199, map #3014.
- **Related:** ADR-0016 (RLS is the authority), ADR-0002 (browser client).

## Context

Every read goes from the browser to the data API on another origin with an `Authorization` header, so the browser sends a CORS
preflight (OPTIONS) before the first use of each distinct URL. The API allows caching a preflight for an hour, but the cache is keyed by
the exact URL and almost every read has its own query string. The open question: does serving `/rest/v1` and `/auth/v1` from the
app's own origin (no preflight) make an open faster, and at what cost in risk?

## Prototype (what exists on the branch)

- `pmo-portal/functions/rest/v1/[[path]].ts` and `functions/auth/v1/[[path]].ts`: Cloudflare Pages Functions; logic and tests in `functions/_lib/proxy.ts`.
- Client switch `VITE_API_SAME_ORIGIN=true` (default unset = unchanged): `src/lib/supabase/sameOriginApi.ts`. Rest and auth calls go to the page origin; storage and edge-function calls still go straight to the real API; the session storage key is pinned to the real API host's key, so a person stays signed in when the switch flips.
- Realtime is not routed (the app has no realtime channel today; the websocket stays direct if one is added).
- Measurement tools: `scripts/perf/same-origin-preview.mjs` (serves a build over h2 and runs the real handler, optional `--hop-ms`), `scripts/perf/same-origin-measure.mjs`; `vite preview` also gets a proxy when `PREVIEW_API_PROXY` is set.

## Measurement

Production build, large-org seed (`scripts/perf/large-org-seed.sql`, 500 projects, 5,000 purchases), signed in as the Executive seed user.
Chromium with CDP throttling: 4x CPU; Fast 4G (150 ms latency, 1.6 Mbit/s down, 0.75 Mbit/s up). A fresh browser per run (no HTTP or preflight cache),
5 runs, **medians**. "First" = first open of the route in that browser; "second" = the same route opened again (full page load, warm HTTP and preflight caches).
The local gateway lacks the production API's `access-control-max-age: 3600`, so a stand-in adds it; the app server and the stand-in API both speak
HTTP/2 over TLS, as the real hosts do. "Settled" = the last request's end once nothing was in flight for 2.5 s.

| Route, visit | Variant | OPTIONS | API requests | First content (ms) | Settled (ms) |
|---|---|---|---|---|---|
| Home, first | direct (today) | 44 | 47 | 9,760 | 25,558 |
| Home, first | same-origin | 0 | 47 | 9,872 | 25,335 |
| Home, first | same-origin + 40 ms edge hop | 0 | 47 | 10,204 | 25,575 |
| Home, second | direct | 0 | 47 | 712 | 9,725 |
| Home, second | same-origin | 0 | 47 | 712 | 9,419 |
| Home, second | same-origin + 40 ms hop | 0 | 47 | 848 | 9,724 |
| Projects, first (after home) | direct | 4 | 28 | 608 | 14,271 |
| Projects, first (after home) | same-origin | 0 | 28 | 672 | 13,888 |
| Projects, first (after home) | same-origin + 40 ms hop | 0 | 28 | 732 | 14,209 |
| Projects, second | direct | 0 | 28 | 648 | 12,556 |
| Projects, second | same-origin | 0 | 28 | 680 | 12,691 |
| Projects, second | same-origin + 40 ms hop | 0 | 28 | 852 | 12,279 |

Per-run spread of "settled" is about 0.3-0.8 s on home and larger on the projects list (two runs of that list settled early at 6-8 s, which a median absorbs).

**Reading.** Same-origin removes the preflights as designed (home first open: 44 to 0). Under this emulation it does **not** move the settled time by more than the
run-to-run spread: home first open 25.6 s direct vs 25.3 s same-origin (about 1%). The screen is limited by transfer and CPU at this throttle
(first content ~10 s is the script download), and preflights run in parallel over HTTP/2, so 44 of them cost little wall time. An earlier run over HTTP/1.1
looked worse for same-origin (26.7 s vs 25.8 s) only because reads then queued behind assets on the same six connections; that was a test-server artefact and is why the final runs use h2.

**Not measured here:** the real edge hop. A 40 ms fixed delay stands in for the Pages Function to the API leg; the real figure depends on where the function runs relative to the API
(the issue's field numbers came from Jakarta, preflight 0.12-0.19 s each). The issue's estimate of 2-4 s per open assumes preflights largely serialise; this emulation does not reproduce that.
Verify with real-user timings before adopting.

## Decision (proposed)

**Do not adopt on this evidence.** Keep the prototype on the branch as a switchable option. Adopt only if real-user timings on a deployed preview show a gain
larger than the edge hop (compare the same page, same network, direct vs `VITE_API_SAME_ORIGIN=true`).
Less invasive options that attack the same cost: fewer distinct read URLs per open (a preflight is per URL), and a preflight-cache-friendly pattern
(identical query strings across opens) — both already in the speed round's scope.

## Security properties of the function (if adopted)

1. **Fixed upstream.** The target is the configured upstream origin plus the incoming path and query; nothing in the request (Host, headers, query, path tricks) can change the host. Non-https upstreams (except loopback in tests) and credentials in the URL are refused; an unset value turns the proxy off (503).
2. **Path allow-list.** Only `/rest/v1/` and `/auth/v1/` are forwarded, checked after URL normalisation (dot segments, encoded dots); encoded slashes are refused. Storage, edge functions and realtime are not reachable through it.
3. **Method allow-list:** GET, HEAD, POST, PUT, PATCH, DELETE.
4. **Token pass-through, no authority.** `Authorization` and `apikey` are forwarded untouched; the function holds no secret, signs nothing and decides nothing. Row-level security stays the only access control (ADR-0016).
5. **Header allow-list in, filtered out.** Only the headers the API needs are forwarded (cookies and `cf-*` are not). The client address is passed as `x-forwarded-for` so the API's per-address sign-in rate limits still see people, not the edge. The answer drops hop-by-hop headers, cookies and CORS headers.
6. **Never cached.** `Cache-Control: no-store` on every answer, upstream validators and `Expires` removed, `Vary: Authorization, apikey`, and the edge fetch bypasses the cache.
7. **No redirect following.** Upstream redirects (the OAuth start) are returned to the browser, never followed by the function.
8. **Errors:** upstream status and body pass through; a network failure is a generic 502 with no upstream detail.
Tests (`functions/_lib/proxy.test.ts`, 15 cases) cover each; breaking the prefix check, the no-store rule or redirect handling turns tests red.

To confirm before any rollout (not done in the prototype): the auth provider's redirect URLs and the OAuth/SSO start through the proxy; request-size and timeout limits of the Pages Functions plan against the largest uploads (uploads stay direct); function request quota against read volume; log redaction of the `Authorization` header in the platform's function logs.

## Cost of the extra hop

Every read gains one edge-to-API leg and Functions requests count against the platform plan's quota. Same-origin removes the browser-to-API connection setup (DNS, TLS) for reads but adds an edge-to-API connection the platform keeps warm. The prototype could not measure the real hop; the 40 ms row is an assumption.

## Rollback

One build-time value: unset `VITE_API_SAME_ORIGIN` (or set it to anything but `true`) and redeploy; the client goes back to calling the API directly. Sessions survive both ways (the storage key is pinned). The function can be left in place (inert) or removed by deleting `pmo-portal/functions/`; unsetting its upstream binding turns it off (503). Because the switch is read at build time, a rollback is one rebuild, not a runtime toggle.
