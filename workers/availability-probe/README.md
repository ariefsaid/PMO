# PMO availability probe (#3306)

An independent, outside-in availability check for a deployed PMO environment, running as a
**Cloudflare Worker on a cron trigger every 15 minutes** (owner ruling 2026-12-01 — not GitHub
Actions). Spec: `docs/specs/ph-availability-probe.spec.md`. Operations: the Probe section of
`docs/runbooks/posthog-operations.md`.

## What one cron tick does

1. `fe` — `GET {FRONTEND_URL}` → 200 + SPA mount marker in the HTML (`id="root"`).
2. `api` — `GET {SUPABASE_URL}/functions/v1/health` → 200, `ok:true`, `service:"pmo-edge"`;
   the baked `version` becomes the `release` property.
3. `journey` — sign in as the least-privilege probe identity (role `Engineer`, owner-created,
   G-F gate) via the Supabase Auth password grant, then `GET /rest/v1/companies?select=id&limit=1`
   (RLS scopes it to the probe's org). Read-only: after the auth grant the journey issues GET
   requests only — there is no write call site on the path.
4. Ingest 4 `probe_run` events (`fe`, `api`, `journey`, aggregate `run`) into PostHog via the
   public capture API (`POST {host}/i/v0/e/`, project token). Strict property allowlist; a
   synthetic `probe:availability` distinct id; `$process_person_profile:false`. Never a URL,
   record id, content, email, name or credential in any property.
5. If a **configured** ingest fails → one Telegram `sendMessage` through the existing approved
   operator bot (ADR-0047; secrets `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID`). This is the
   independent path that still works when PostHog itself is down. Unconfigured → a strict no-op.

Every outbound request is bounded (10 s checks, 3 s ingest, 5 s notify); timeouts classify as
failures with stable error codes — a probe failure is never a crash.

## Layout

| File | Role |
|---|---|
| `wrangler.toml` | cron `*/15 * * * *` (UTC), no secret values committed |
| `src/index.ts` | `scheduled` + `fetch` (`GET /__probe/run` drill endpoint, bearer-guarded) |
| `src/env.ts` | config parsing/validation (names errors only; never echoes values) |
| `src/checks.ts` | the three checks + bounded fetch |
| `src/probeResult.ts` | the pure `probe_run` event contract (allowlist enforcement point) |
| `src/posthog.ts` | capture-API ingestion with failure tallying |
| `src/notify.ts` | the independent Telegram path (off until configured) |
| `src/run.ts` | one invocation: checks → events → ingest → (notify) |
| `test/` | 43 unit tests, plain `node --test --experimental-strip-types`, zero dependencies |
| `probe-local.ts` | AC-11 live acceptance runner (local capture receiver instead of PostHog) |
| `acceptance-box.sh` | the test-box proof script (build + boot + identity + serve + run) |

## Run the tests

```sh
cd workers/availability-probe
npm test        # node --experimental-strip-types --test test/*.test.ts test/*.test.mjs
```

## Deploy (owner gate G-E — not executed by the builder)

```sh
cd workers/availability-probe
npx wrangler deploy
# then set the secrets (see wrangler.toml for the documented list):
npx wrangler secret put SUPABASE_ANON_KEY POSTHOG_PROJECT_KEY PROBE_EMAIL PROBE_PASSWORD
# optional paths:
npx wrangler secret put TELEGRAM_BOT_TOKEN TELEGRAM_CHAT_ID TRIGGER_SECRET
```

Free-plan fit (verified https://developers.cloudflare.com/workers/platform/pricing/): 100k
requests/day — one cron tick + 6 outbound calls per 15 min ≈ 100 requests/day. 10 ms CPU per
invocation — the tick parses four small JSON bodies.

## Remaining gates (owned by the owner, in order)

1. **G-F identity** — create the probe identity in the target environment (role `Engineer`),
   document it as a probe account (never counted as a customer), assert once that a write is
   RLS-refused for it (AC-15).
2. **G-E deploy + secrets** — `npx wrangler deploy` with the secrets above.
3. **G-C alerts** — create the composite probe alert (click-path in
   `docs/runbooks/posthog-operations.md` § Probe), after the worker has run green for a day.
4. **Drills** — the three drills (stale alarm, 3-failure alarm, PostHog-down Telegram path) per
   the runbook section.
