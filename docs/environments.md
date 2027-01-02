# Environments & Supabase CLI hygiene

> "The Director" in this page means the agent session doing the work, acting on the owner's word.

The binding rules live in `CLAUDE.md` (§ Supabase environments). This is the **full reference + registry**.
Mental model: **one source of truth = `supabase/migrations/` + `seed.sql` (in git); each environment is just a
different connection target** for that same schema.

## Topology (current)

- **`local`** = where you develop **and test** — the Docker stack (`supabase start` / `supabase db reset`).
  Its keys are the well-known local dev keys (not secret).
- **`prod`** = the **Supabase Cloud** project — **reclassified STAGING/DEMO (owner, 2026-07-04):** it is
  the demo/staging instance, NOT where paying clients will live. The env label + `db-push-prod.sh` script
  names are kept for continuity; treat "prod" in tooling as "the hosted staging project". Its DB connection
  string is a **secret, stored in 1Password** (vault `AS`).
- **Real production (GTM)** = per-client environments, topology being decided 2026-07-04 (candidates:
  per-client Supabase Cloud Pro projects + CF Pages, vs self-hosted VPS compose stacks). Recorded here +
  ADR once locked.
- **`selfhost`** (later) = a VPS Docker Supabase — a future target with the same schema.
- A separate **hosted `test`/staging** project is not used yet; `scripts/db-push-test.sh` + `supabase/op.test.env`
  are dormant forward-compat for when one is added.

## Registry (fill in as each env is created — refs/URLs/anon keys are public-safe; secrets are NOT)

| Env | Supabase project ref | API URL | Anon key | Frontend | Migrations | Seed |
|---|---|---|---|---|---|---|
| `local` | — (Docker) | `http://127.0.0.1:54321` | local key in `pmo-portal/.env.local` | `npm run dev` | `supabase db reset` | `seed.sql` (auto) |
| `prod` (cloud) | `prwccpsiumjzvnwjlkwq` | `https://prwccpsiumjzvnwjlkwq.supabase.co` | anon key in CF env vars | **Cloudflare Pages** `production` branch → https://pmo-bfb.pages.dev | `scripts/db-push-prod.sh` | **demo-deploy posture:** full demo seed via `scripts/db-seed-prod.sh` (see below). For a *real* tenant: never seed. |
| `selfhost` (later) | n/a (VPS) | `https://<domain>` | `<fill-in>` | a `selfhost` host env | `db push --db-url …@vps` | reference data only |
| _(one row per real client, appended by `scripts/provision-client.sh`'s registry-row emit at the end of a provisioning run — never a secret)_ | | | | | | |

### Per-client provisioning (real production, GTM — ADR-0047)

Each paying client gets its OWN Supabase Cloud Pro project + Cloudflare Pages project (never the
legacy `prod` cloud project above, which is reclassified staging/demo per the Topology section).
Provisioned via `scripts/provision-client.sh <slug>` (typed-confirm + `op-get.sh` + `--check`
read-only mode, mirrors `db-push-prod.sh`) — this **is** the Operator's "add org" operation at the
<~5-deployment scale (no in-app UI). Coordinates for a new client live in `supabase/op.<slug>.env`
(copy `supabase/op.CLIENT-SLUG.env.template`, gitignored per-client secrets file convention already
used by `op.*.env` files). Readiness is verified by `scripts/check-client-readiness.mjs` (sibling of
`scripts/check-agent-prod-readiness.mjs` — same presence-only-secrets / SKIPPED-not-FAILED
philosophy). Manual-vs-CLI split + full runbook: `docs/plans/2026-07-04-onboarding-tooling.md`
§Slice 5 + `docs/specs/onboarding-tooling.spec.md` §"Deliverable 1". The registry row above is
appended automatically at the end of a successful provisioning run (public-safe fields only — ref/
URL/anon key/frontend/migrations/seed — never a secret).

### Onboarding scripts have their own dependencies (`scripts/package.json`)

`scripts/import-historical.mjs` needs `@supabase/supabase-js` and `scripts/lib/provisionOrgAdmin.mjs`
needs `pg`, but the repo has **no root `node_modules`** (the app's deps live under `pmo-portal/`). The
`scripts/` directory therefore carries its own `package.json`. Run this **once** before invoking any
onboarding script:

```bash
npm --prefix scripts install
```

Then run the scripts from the repo root, e.g.:

```bash
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=$(scripts/op-get.sh …) \
  node scripts/import-historical.mjs --org-id <uuid> --file scripts/templates/procurement_cases.csv [--dry-run]
```

`scripts/node_modules/` is gitignored; `scripts/package-lock.json` is committed (pins mirror
`pmo-portal/package.json`). `--dry-run` performs zero writes (skips the typed-org-name confirm) and is
the safe way to preview a load.

## Which command hits which target

| Command | Target | Notes |
|---|---|---|
| `supabase start` / `stop` | **local** Docker | dev + test DB on `127.0.0.1` |
| `supabase db reset` | **local** Docker | re-applies migrations **+ runs `seed.sql`** locally |
| `supabase login` / `link` | account / repo↔cloud pointer | `link` writes `supabase/.temp/` (gitignored, **per-repo**). No DB touched. |
| `scripts/db-push-prod.sh` | **prod** (cloud) | secret via 1Password; explicit `--db-url`; typed `prod` confirm; **never seeds** |
| `scripts/db-push-prod.sh --check` | **prod** (cloud) | resolve secret + `select 1`, **no push** — the "is prod usable?" check |
| `scripts/db-push-test.sh` | future hosted test | **dormant** — today test = local Docker |
| `supabase db push` (raw) | the **linked** cloud | avoid — use the scripts (they pass an explicit `--db-url`) |

`login`/`link` are account/cloud-side and **never** affect the local Docker stack. `config.toml`'s
`project_id` is only the local stack name — it binds to no cloud project.

## Local stack hygiene — parallel / multi-worktree development (binding)

Multiple agents/worktrees develop this repo at once. The local Supabase stack is **one shared
Docker stack keyed by the `config.toml` `project_id` (`pmo-portal`)** — **every PMO worktree drives
the SAME stack.** This is the #1 parallel-dev footgun; the rules below are binding.

- **`db reset` is global, not per-worktree.** Running `supabase db reset` from worktree A re-applies
  **A's** migrations + seed to the single shared DB, clobbering whatever schema/state worktree B left.
  → **Serialize all DB-driving work** (migrations, `supabase test db`/pgTAP, Playwright e2e) across
  worktrees. Before trusting a DB result, know **which worktree's migrations are currently applied** —
  if unsure, `db reset` from *your* worktree first. (Real incident 2026-06-12: a pgTAP run launched
  from the `main` worktree silently reset the shared DB to main's schema mid-feature.)
- **Never run two DB-driving tasks concurrently** (even across worktrees) — they corrupt each other.
  Two `db reset`s, or a pgTAP run racing an e2e run, is the failure. FE-only work (vitest is mocked,
  `typecheck`, `lint`, `build`) needs **no** stack and may run in parallel freely.
- **pgTAP needs a pristine base; e2e mutates and persists.** Running `supabase test db` right after a
  Playwright e2e run gives **false pgTAP failures** — e2e mutations (e.g. winning a deal) persist and
  skew count/aggregate assertions. Always `db reset` **between** an e2e run and pgTAP. (Real incident:
  test 0044 "failed" only because an AC-1011 e2e had moved a pipeline deal first.)
- **`fullyParallel` e2e flakes under local resource pressure.** On a loaded machine you'll see spurious
  "element should be visible / observed none" timeouts; the same specs pass `--workers=1` in isolation.
  Don't treat a local full-parallel e2e run as a gate signal — re-run suspects serially, and trust **CI**
  (clean env) as the authority.

### CI is the isolated-DB-per-PR pool — parallelize verification THERE, not locally

> This is the **parallel-mode** verification path (`docs/kanna-program.md` §1 — an opt-in transient mode). The
> **series-default SOP** just uses the single local stack; reach for the pattern below only during a parallel push.

The local stack is ONE shared lock; **CI is not.** PMO is a **public repo ⇒ unlimited free GitHub-Actions
minutes**, and each PR's `integration` job spins up its **own** Postgres + pgTAP + full e2e on a clean
runner. So parallel PRs verify **in parallel, in isolation, at zero local RAM** — CI is effectively the
"multi-branch database" that free Supabase doesn't give you (Supabase Branching is **paid**; and you must
never `db reset` the single cloud/prod DB).

**The parallel-build pattern (binding for parallel work):**
- Build N independent features in **N worktrees** — FE/logic is cheap RAM; the DB is the only local lock.
- Push **a PR per feature** → CI runs each one's isolated DB verification concurrently.
- The Director verifies from **CI** (`gh pr checks <n>`) + light local checks (unit / typecheck / a
  targeted run); merge **serially**. The local stack comes up only for **interactive DB debugging** —
  `supabase stop` otherwise (it's the biggest persistent RAM chunk; see RAM levers below).
- **Re-run a confirmed-flake integration job** (`gh run rerun <id> --failed`) rather than fighting it
  locally — CI flakes (Supabase container-restart 502s, mutation-spec retry-pollution) are routine, not
  signal. Diagnose the failing spec first; only re-run if it's unrelated to the diff.

Render / Cloudflare-free do **not** substitute for the Supabase test stack (a bare Postgres lacks
Supabase's auth/RLS/storage/pgTAP). Full parallel/serialized-owner operating model: `docs/kanna-program.md` §1.

### RAM / disk cleanup (the stack + browsers are the hogs)

- **Stop the stack when not DB-testing.** It's multi-GB and the biggest persistent chunk. **`supabase
  stop` is a *partial* stop** — it leaves the core `db` container UP (observed). To fully release RAM use
  **`supabase stop --no-backup`** (or `docker stop $(docker ps -q --filter name=pmo-portal)`). Bring it
  up only for migration/pgTAP/e2e phases; down otherwise.
- **Close browsers after every rendered check** — `agent-browser close` / kill stray Chromium and
  `@playwright/mcp` servers immediately; they accumulate and (with the stack + the Electron app's
  context) have crashed the Claude app at >20 GB, killing in-flight agent runs.
- **Reclaim Docker disk periodically.** Stopped containers + dangling images pile up fast (seen: ~40 GB
  reclaimable). **`docker container prune` + `docker image prune`** are safe — they touch only *stopped*
  containers / *dangling* images, never a running stack or its **volumes** (Supabase data lives in volumes,
  which survive). ⚠ This host also runs **other projects' stacks** (e.g. `gordi-mos`) — `docker container
  prune` spares their *running* containers, but **never** `docker volume prune` or `docker system prune
  --volumes` (that destroys other projects' DB data).
- **Prune merged worktrees promptly, but verify the merge first.** Require the PR state to be
  `MERGED` and its reported merge commit to be reachable from the intended remote base. Capture the PR's
  `headRefOid`; require `git rev-parse <branch>` to equal it and, if the remote branch exists, require
  `git ls-remote --heads origin refs/heads/<branch>` to report the same OID. Stop and preserve either
  branch on divergence. Confirm the exact issue worktree is clean, then run
  `git worktree remove <exact-path>` (never `--force`) and `git worktree prune`. Delete the local branch
  afterwards with `git branch -d <branch>` (a verified squash merge may require `-D` only after exact-tip
  verification), recheck the remote tip, and delete the still-matching repository-owned remote branch last
  with `git push origin --delete <branch>`. Each stale worktree carries a
  `node_modules`/test-artifact footprint and is another accidental `db reset` surface, but apparent
  staleness is never authority to discard unverified work.

## Secrets via 1Password (`op-get.sh`)

The cloud DB connection string is a secret. It is **never** stored in a file in the repo. Instead it lives in
1Password (vault `AS`) and is fetched at runtime by the sanctioned host tool **`op-get.sh <item> <vault>
<field>`**, which loads the 1Password **service-account token itself** (from `~/.op-token`). Scripts call
`op-get.sh`; nothing here ever reads the token file.

What's committed is only the **coordinates** (item / vault / field — not secret): `supabase/op.prod.env`.

**One-time setup (you):** in 1Password vault `AS`, create an item `pmo-supabase-prod` with a field labelled
`URL` (the field is labelled `URL`, matching `supabase/op.prod.env`) = a **session-mode** connection URI (dashboard → Settings → Database → Connection string). Use the
**Direct connection** (port 5432; IPv6 — or the IPv4 add-on) or the **Session pooler** (port 5432,
`postgres.<ref>` user — IPv4-friendly). **Not** the **Transaction pooler (6543)** — its transaction mode lacks
session features (prepared statements, advisory locks) and breaks `supabase db push` / DDL. (6543 is for
serverless *app* runtime; the app here uses the HTTPS REST API + anon key, not a Postgres socket, so it's
irrelevant.) Adjust `supabase/op.prod.env` if you name the item/field differently.

**Confirm prod is usable (one command):**
```bash
scripts/db-push-prod.sh --check      # → "✓ PROD is usable (1Password resolved + DB reachable)."
```

**Read-only prod queries (agents and humans):** `scripts/prod-read.sh -c "<sql>"` (or `-f file.sql`, or stdin).
Same 1Password coordinates, URL never printed, session forced read-only (SQL that tries to undo that is refused),
psql in a throwaway `postgres:17-alpine` container. Auto mode blocks ad-hoc prod reads, and a chat OK does not
unlock them — the owner allow-lists this one script (`Bash(scripts/prod-read.sh:*)` in `.claude/settings.local.json`).

**Fallback (no 1Password):** the gitignored `supabase/.env.prod` may hold `SUPABASE_PROD_DB_URL=…` instead;
the script uses it only when `op-get.sh` is unavailable. Never commit it.

Other secrets: the **service-role key** is SECRET (1Password only; NEVER client-side). The **anon key** is
public-safe — it ships in the frontend bundle, so it lives in the host's env vars / `.env.local`, not 1Password.

## Frontend on Cloudflare Pages (build-time env binding)

The SPA inlines `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` at **build** time → each build is bolted to one
backend. The **anon key is public-safe** (it ships in the bundle; RLS is the authority), so it lives in the host's
plaintext build env vars — no 1Password needed for the frontend.

**Cloudflare Pages project settings** (project `pmo`, account `2484…1bbf`):
- **Production branch:** `production` (the live deploy). **Preview deploys are OFF** (`preview_deployment_setting: none`,
  CF API) — `main`/`dev`/feature branches/PRs do NOT build, to conserve the 500-builds/month free quota; only a push to
  `production` builds. **Release by merging/pushing `main → production`.** (Set via the CF API; wrangler has no setter for
  an existing project. Re-enable previews only if PR preview URLs are worth the build spend.)
- **Root directory:** `pmo-portal`  ·  **Build command:** `npm run build`  ·  **Build output directory:** `dist`
- **Node:** pinned via `pmo-portal/.node-version` (22) — no env var needed.
- **SPA routing:** `pmo-portal/public/_redirects` (`/*  /index.html  200`) is copied into `dist/` by Vite, so
  deep links (`/projects/:id`) resolve client-side instead of 404ing. (Already in the repo.)
- **Environment variables** (set on the **Production** environment — and Preview if you want PR previews):
  - `VITE_SUPABASE_URL` = `https://<project-ref>.supabase.co` (Supabase → Settings → API)
  - `VITE_SUPABASE_ANON_KEY` = the **anon / public** key (Settings → API) — NOT the service_role key
  - `VITE_APP_ENV` = `prod` (hides the env badge; use `test`/`local` elsewhere to show it)
  - `VITE_DEMO_MODE` = `true` **(client demo only)** — surfaces the demo-login panel on the login page
    (shows `admin@acme.test / Passw0rd!dev` + a "Use demo login" fill button). **Omit it on a real prod
    deploy** so the credential never shows. The demo admin user is created by `supabase/seed-admin.sql`
    (admin-only, no business data — run it once against the cloud).
  - `VITE_POSTHOG_KEY` = the public PostHog project key for the owner's US Cloud project.
  - `VITE_POSTHOG_HOST` = `https://us.i.posthog.com` unless the project settings provide a more specific
    ingestion host.
  - `VITE_ANALYTICS_ENABLED` = `false` for the deployed client demo unless running non-demo analytics.
    Analytics still initializes when `VITE_DEMO_MODE=true`.
  - **Legal pages (set per client at provisioning, FR-LEG-006/007):** every value has a
    presentable default so an unset var never renders a bracket placeholder (I6).
    - `VITE_LEGAL_ENTITY_NAME` = the legal entity name shown on Terms/Privacy (default `PMO Portal`).
    - `VITE_LEGAL_DOMAIN` = the public domain (default `pmoportal.app`).
    - `VITE_LEGAL_CONTACT_EMAIL` = the contact/support email (default `support@pmoportal.app`).
    - `VITE_HELP_WHATSAPP` = E.164 WhatsApp support number, e.g. `6281234567890` (default empty → Help link omitted entirely, FR-LEG-010).
    - `VITE_HOSTING_LOCATION` = the data-residency location disclosed on Privacy (default `Singapore`; per-client per ADR-0047; staging is Sydney).

### PostHog demo analytics flags

PostHog is gated by `VITE_DEMO_MODE=true || VITE_ANALYTICS_ENABLED=true`.

- Deployed demo with no URL flag defaults to `demo_audience=prospect` and `demo_account=default`.
- Local/dev defaults to `demo_audience=internal` and `demo_account=local`.
- `?da=internal` marks deployed internal testing and disables replay/autocapture.
- `?da=prospect` marks a prospect demo as `demo_account=default`.
- `?da=comp1` marks a prospect demo as `demo_account=comp1`; use any safe slug for separate client
  showcase sessions.
- `?demo_account=<safe-slug>` may override the account label when needed.

Session replay and click-only autocapture run only for deployed prospect demo sessions. Internal,
local/dev, and analytics-only sessions keep route tracking and explicit safe events but disable replay
and autocapture. PostHog dashboards are a required follow-up after this instrumentation emits data;
dashboard setup is not part of the first instrumentation PR.

**Local dev** points at the local stack: `pmo-portal/.env.local` with `VITE_SUPABASE_URL=http://127.0.0.1:54321`,
the local anon key, and `VITE_APP_ENV=local` (the `<EnvBadge>` then shows a "LOCAL" ribbon — non-prod builds badge
the backend so a deploy can never silently talk to the wrong one).

## Edge Functions (local dev + prod deploy)

Two Deno **Supabase Edge Functions** live in `supabase/functions/`: **`agent-chat`** (the A1–A4
agent-native LLM deputy — streaming SSE, read-only `query_entity` + approve-gated write actions +
compose-a-view) and **`compose-view`** (the AI view-composer). They are the app's **first
server-side tier** — everything else is SPA → Supabase REST. Both hold `OPENROUTER_API_KEY` and act
under the **caller's JWT** (deputy auth; RLS is the ceiling). Registered in `config.toml` as
`[functions.agent-chat]` / `[functions.compose-view]` with `verify_jwt = false` (the handler
verifies the JWT itself to return a typed 401). Logic is unit-tested via the pure `handler.ts`
(importable in Vitest); `index.ts` is integration-only (ADR-0039).

**They do NOT run in CI or in this remote container.** `config.toml` has `[edge_runtime] enabled =
false` — the local Deno image can't reach `deno.land` in the CI/container env and its failed health
check tears down the whole stack. So the agent e2e specs **mock** `agent-chat` via `page.route`
(no live LLM). Live end-to-end testing must happen on a real local machine with internet.

### Local dev (real LLM, on your machine)

Prereqs: Docker + local stack up, internet to `deno.land`/npm, a real OpenRouter API key
(`https://openrouter.ai/keys`).

```bash
cp supabase/functions/.env.example supabase/functions/.env   # fill OPENROUTER_API_KEY (and optionally AGENT_MODEL_DEFAULT / AGENT_MODEL_COMPOSE)
supabase start                                                # local stack
supabase functions serve agent-chat compose-view \
  --env-file supabase/functions/.env --no-verify-jwt          # standalone Deno runtime, hot-reload
```
`functions serve` runs its own edge runtime on demand, so you do **not** flip the committed
`[edge_runtime] enabled=false` (which would break CI/this container). The SPA already targets
`${VITE_SUPABASE_URL}/functions/v1/<name>`, so with `.env.local` pointing at the local stack and
`VITE_FEATURES_AGENT_ASSISTANT=true`, `npm run dev` → ⌘J drives a real agent against your local DB.
`SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` are auto-injected by the runtime;
only `OPENROUTER_API_KEY` must be supplied. `supabase/functions/.env.example` now documents
`OPENROUTER_API_KEY` / `AGENT_MODEL_DEFAULT` / `AGENT_MODEL_COMPOSE` in place of `ANTHROPIC_API_KEY`.

### Assistant tool-set mode (non-secret setting)

`agent-chat` reads `AGENT_TOOL_MODE` on every request (never at boot), so changing it needs no code
release (FR-ACG-080). `legacy` (the default for unset or any other value) offers today's tools; `both`
offers today's plus `find`, `read` and `act` and tells the model to prefer the new ones; `new` offers only
`find`, `read`, `act`, `ask_user`, `compose_view` (+ `notify` while automations are on). The mode and the
catalog version ride on every AI trace and generation event (`tool_mode`, `catalog_version`). Set it on
the Edge Function's environment the same way as the other non-secret flags; flip the default only after the
eval gate (`docs/plans/2026-11-28-assistant-catalog.md` S8).

### Prod deploy of the edge functions

Deploy **all** functions with the git SHA baked into the bundle, so each reports the version it runs:

```bash
scripts/stamp-edge-fns.sh --project-ref <cloud ref>            # all functions (or name a subset)
curl -s https://<ref>.supabase.co/functions/v1/health            # must report the SHA you just stamped
```

Function secrets (`OPENROUTER_API_KEY`, `AGENT_ALLOWED_ORIGIN`, the Telegram/BetterStack ones) are set once
with `supabase secrets set` and survive redeploys. Order for a promote: DB (`db-push-prod.sh`) → functions →
frontend — DB-ahead-of-FE is safe, FE-ahead-of-DB is not. The frontend step is
`OWNER_OK="<owner's words>" scripts/ship-prod.sh <tag>`: it pushes the tag's commit to `production`, waits until
the live `version.json` names that commit, then runs the hosted-grant sweep (§ Prod migration state;
`--sweep-only` runs the sweep alone). State of what is deployed: `supabase functions list`
and the health endpoint, never this file.

**Who runs which step (updated 2026-10-14).** The auto-mode safety check has varied: on 2026-10-09 it refused the
function deploy and the management-token read even with the owner's yes; on 2026-10-14, with the owner's
"deploy when green", it allowed the whole sequence. So the session runs `scripts/db-push-prod.sh`, the function
deploy (token resolved inline, never written to a file), the health check, the `main` → `production` push and the
hosted-grant sweep and the after-push probes (owner, 2026-10-16: the session runs the probe driver too, in the
background, and reports its result) — and if a step is refused, stops there and hands the owner that exact command
(never work around a refusal). The probe driver rotates the smoke-org Admin password and keeps the probe secrets
inside its one process.
⚑ GoTrue throttles password sign-ins right after the two smokes — wait a minute before the isolation probe's
sign-in. ⚑ Read the cloud DB (sweeps, counts, migration level) with `scripts/prod-read.sh`, never the `supabase`
CLI with `--linked` (it needs a management token the session lacks; `.claude/hooks/prod-db-path-gate.sh` blocks it).

### Production auth floor (cloud project — NOT in the committed `config.toml`)

⚠ The repo's `supabase/config.toml` is the **local-dev** config (open signup, confirmations off,
SMTP commented, `localhost` redirects) — correct for `supabase db reset` on a laptop, **wrong for
production**. The auth floor (issue #2) is enforced by configuring the **cloud project's Auth
settings** at deploy; a gpt-5.5 audit (2026-07-07) correctly flagged that these were assumed, not
codified. Apply on each per-client Cloud project (Dashboard → Authentication, or the Management API)
before that client goes live — this is the binding checklist:

- [ ] **Disable public signup** — invite-only (`enable_signup = false`). Users arrive via the
      `admin-invite-user` edge fn, not self-serve registration.
- [ ] **Enable email confirmations** (`enable_confirmations = true`) — no unconfirmed logins.
- [ ] **Configure Resend SMTP** (sender + host/port/user; API key via `op-get.sh`, never a file) —
      replaces the commented-out local SMTP so invite/reset/confirm emails actually send.
- [ ] **Redirect allowlist = prod HTTPS only** — `site_url` + `additional_redirect_urls` set to the
      client's CF Pages origin(s); **remove every `localhost`/`127.0.0.1` entry** (a stray localhost
      redirect misroutes invite links, root-caused earlier in auth-floor).
- [ ] **Rotate/disable the seed dev credentials** — the `*@acme.test` / `operator@pmo.test` seed
      logins (password `Passw0rd!dev`) are **local-only**; a real tenant is never seeded
      (`db-seed-prod.sh` is demo-only) so they never exist there — confirm the project was pushed
      with `db-push-prod.sh` (schema only), not seeded.
- [ ] **`auto_expose_new_tables = false`** — keep the conservative default; new tables require an
      explicit GRANT/PostgREST exposure, so nothing leaks to the API by accident.

(Note: for the shared STAGING/DEMO project `prwccpsiumjzvnwjlkwq`, demo seed + open settings are
intentional — this checklist governs *real* per-client tenants only.)

**⚑ This checklist is no longer just a manual reminder — it is an ENFORCED pre-flight
(audit follow-up, #1 MVP-blocker, 2026-07-07).** A manually-executed checklist is not a strong
enough floor for a public repo (a real client's project ref is discoverable) — one skipped step
could leave open self-signup on a real tenant. `scripts/check-auth-floor.mjs` calls the Supabase
**Management API** (`GET /v1/projects/{ref}/config/auth`, read-only) and asserts the three
machine-checkable items above (signup disabled, confirmations required, no localhost in the
redirect allowlist/`site_url`) against the *actual deployed config* — not a human's memory of the
dashboard. `scripts/provision-client.sh` runs it as a **hard gate before `db push`**: it refuses to
provision if the auth floor isn't configured yet. (SMTP config and seed-credential rotation are not
Management-API-checkable today and remain manual/checklist items above.)

```bash
SUPABASE_ACCESS_TOKEN=<a Management API personal access token, e.g. via op-get.sh> \
SUPABASE_PROJECT_REF=<the client project's ref> \
node scripts/check-auth-floor.mjs
```

Exit 0 = all three settings verified production-safe; exit 1 = at least one FAIL (or the
token/ref wasn't supplied — can't verify, so it never reports a pass). `provision-client.sh <slug>`
runs this automatically before applying migrations; `--skip-auth-check` bypasses it and is valid
**only** for the shared STAGING/DEMO project, never a real client tenant (prints a loud warning).

### Server size settings (`scripts/server-size.mjs`)

The free and paid servers need different database settings. One command shows or applies them:
[runbooks/server-size.md](runbooks/server-size.md).

### Agent prod-readiness check (`scripts/check-agent-prod-readiness.mjs`)

Before enabling the agent tier against a real deployment (or as a periodic health check),
run the read-only checklist script:

```bash
PMO_READINESS_BASE_URL=https://<ref>.supabase.co/functions/v1 \
PMO_READINESS_BEARER=<a real user JWT, or the service-role key for agent-dispatch> \
OPENROUTER_API_KEY=<already in your shell if you sourced the prod secrets> \
node scripts/check-agent-prod-readiness.mjs           # add --live to fire one real agent-chat call
```

It checks, and reports SKIPPED (not FAILED) when an input is not supplied:
- **(a) Reachability** — an unauthenticated probe to each of `agent-chat` / `compose-view` /
  `agent-dispatch` expects **401** (the function is deployed and enforcing auth); an authenticated
  probe (with `PMO_READINESS_BEARER`) expects **2xx**. A `404` means "not deployed"; a network
  error means "unreachable"; a `5xx` with auth means "deployed but erroring" — the script reports
  which, so a failure is diagnosable without opening a dashboard.
- **(b) Required secrets** — presence-only (never the value) of `OPENROUTER_API_KEY` in the
  **invoking shell's** own environment. This is NOT a remote check of the deployed project's
  secrets (no Supabase Management API token is wired) — confirm those separately with
  `supabase secrets list` against the linked project.
- **(c) pg_cron GUCs** — `app.settings.dispatch_url` / `app.settings.service_role_key` (migration
  0048's per-minute tick) are **not remotely checkable** from this script; it prints the exact
  `SHOW app.settings.…;` command to run against the deployed Postgres to confirm they are set.
- **(d) Synthetic dry-run** (opt-in, `--live`) — fires one real `agent-chat` POST (spends a token/
  model call) to confirm the full request path works end-to-end. Off by default so a plain
  `--check`-style run never spends anything.

It **never reads `.env` files or 1Password** — every input is a plain env var the operator's own
shell already has (e.g. from `op-get.sh`, per the Secrets section above). This does **not**
automate the live-mint verify (minting a real owner JWT and firing a real automation against prod
data stays a manual, owner-instructed step) — it only enumerates and checks what is safe to check
mechanically. Unit tests for its pure classification logic:
`scripts/check-agent-prod-readiness.test.mjs` (`node --test`).

**Superseded by** the "Observability & alerting" section below — the durable `error_events` table +
Telegram webhook alert this paragraph used to flag as not-yet-built now exists (observability floor,
`docs/specs/observability-floor.spec.md` + `observability-floor plan (2026-07-04, in git history)`).

### Edge-function dependency pins (`deno.json`)

Each function's `deno.json` pins its packages to exact versions, and nothing bumps them: Dependabot is scoped
to `github-actions`, and `scripts/audit-prod.mjs` audits the npm trees the app ships. One command reports
every pin with its latest published version and advisory status, and the release checklist runs it
(step 0b of "The standard promote"):

```bash
node scripts/check-edge-fn-pins.mjs   # exit 1 on an advisory, drift, or a pin it cannot verify
```

Being behind latest is reported, not failed; an advisory is a release blocker. Every registry and advisory
lookup is retried 3× with backoff (1s, 3s, 9s) inside the check, so a registry blip cannot red the release run;
a real outage still fails closed and names the lookup. How to bump them (all pins in one PR, locks
regenerated, edge lane proved) and the cadence are in
[`docs/runbooks/edge-fn-pins.md`](runbooks/edge-fn-pins.md). CI runs the same command on a pull request to
`main`.

## ERPNext integration API-user setup — statement metadata

Before enabling saved financial statements, the integration API user needs access to ERPNext's
standard financial reports and **READ** permission on these metadata doctypes:

- **Company:** the connected company's `name`, `default_currency` and `default_finance_book`.
  The finance-book field must be readable; a returned null or blank value is valid.
- **Accounts Settings:** `ignore_is_opening_check_for_reporting` and
  `ignore_account_closing_balance`.
- **Currency:** the company's currency record, including `fraction_units` and `number_format`.

Verify document reads with that API user. A successful Company identity-list request alone does
not establish document READ access or access to the required fields. System Settings access and
the System Manager role are not prerequisites for statement display.

The read-only production readiness probe must confirm these three reads before statements go
live. If a read is denied, the ERPNext administrator corrects the API user's role permissions and
reruns the probe. This requirement does not authorize a production permission change by an agent.

## ERPNext v15 dev bed (P2)

> ⚑ **2026-09-02, `DD-OPS-10`:** RIS's target major is **v16** and a v16.33 **test instance** exists (self-hosted on the
> owner's Oracle ARM VM; coordinates owner-held, TLS via Caddy, app port localhost-only — runbook in the owner's private
> notes, ticket [#590](https://github.com/ariefsaid/PMO/issues/590)). This local v15 bed stays the adapter's
> proving ground until the #481 dry-run passes on v16, after which the pin below moves with it.

The ERPNext adapter (ADR-0055 P2 phase, `docs/plans/2026-07-11-erpnext-adapter.md`) needs a real
ERPNext instance to build/test against — a **second Docker stack**, entirely separate from the
`supabase_*` local stack. It is the P2 **dev bed only** — never CI (the money e2e it backs is
local-only, `.github/workflows/ci.yml`'s `integration` job runs the bench-free served-fn smoke
instead; see task 0.3 of the plan above).

**Stand up** from `~/Coding/frappe-docker-pmo` (a sibling checkout of the upstream
[`frappe_docker`](https://github.com/frappe/frappe_docker) repo, NOT part of this repo):

```bash
cd ~/Coding/frappe-docker-pmo
docker compose -p pmo-erpnext -f pwd.yml up -d
```

- **Site:** `frontend` at `http://localhost:8080`.
- **Image:** `frappe/erpnext:v15.94.3` (frappe `15.96.0` / erpnext `15.94.3`) — pinned to keep the
  P2 contract notes (`docs/spikes/2026-07-11-p2-intake-research.md`) ground-truth-valid; a minor
  bump needs a re-run of the version-handshake proof (task 2.x, `GET
  /api/method/frappe.utils.change_log.get_versions`).
- **Setup-wizard-completed:** company `PMO Smoke Co`, currency IDR, Standard COA — so the full
  account tree + cost center + warehouse defaults exist (R9 §0 prerequisite for the Payment Entry /
  Purchase Invoice create flows in slice 6).
- **Footprint:** ~724 MiB RAM, 9 containers, port 8080 — zero overlap with any `supabase_*` stack
  (which uses 543xx).
- **Credentials:** the site admin password + any minted `api_key`/`api_secret` pairs live **ONLY**
  in `~/Coding/frappe-docker-pmo/PMO-BENCH-NOTES.md` — **never in this repo** (NFR-ENA-SEC-002, the
  same "no secret value ever enters the DB or the browser" rule that governs `external_org_bindings`
  in the shipped seam). Do not commit that notes file into any repo; it is a local-machine-only
  runbook.

**Running the served ERPNext lane (recipe, 2026-09-14 — the whole lane went green on `dev` this way):**
```bash
# 1. bench pair — the bench is disposable; mint (or re-mint) a pair as Administrator, no admin password needed:
cd ~/Coding/frappe-docker-pmo && docker compose -p pmo-erpnext -f pwd.yml exec -T backend \
  bench --site frontend execute frappe.core.doctype.user.user.generate_keys --kwargs "{'user':'Administrator'}"
# 2. export, in the shell that runs the lane (values never in the repo):
#    ERPNEXT_BENCH_API_KEY / ERPNEXT_BENCH_API_SECRET  (the Playwright process talks to the bench directly)
#    LOCAL_BENCH_KEY / LOCAL_BENCH_SECRET              (same pair, forwarded to the served functions for secret_ref 'local-bench')
#    E2E_INLINE_KEY / E2E_INLINE_SECRET                (same pair, forwarded to the served functions for secret_ref 'e2e-inline'; AC-ENA-040 needs it)
#    ERPNEXT_SWEEP_SECRET=<any test value>            (spec and served sweep must agree; serve-functions forwards it)
#    DEMO_ERP_WEBHOOK_SECRET=local-e2e-webhook-secret  (must equal the Vault value seed.sql creates under that name)
#    ERPNEXT_TEST_FAULTS=1
#    ERPNEXT_TEST_FAULTS_ALLOW_HOST=localhost,127.0.0.1  # ⚑ Kong forwards the host WITHOUT the port — port-suffixed values alone never match
#    (ERPNEXT_SITE_URL / ERPNEXT_BENCH_URL default to host.docker.internal:8080 / localhost:8080 — leave them;
#     only AC-ENA-050/051 give ERPNEXT_SITE_URL no default, and skip until it is exported)
#    serve-functions.sh sets ERPNEXT_ALLOW_LOCAL_BENCH=1 for you: the ERP host guard then lets the served
#    functions reach the plain-http bench, but only the origins in ERPNEXT_LOCAL_BENCH_ORIGINS (default
#    http://host.docker.internal:8080,http://localhost:8080) and only while SUPABASE_URL is a local stack —
#    it is inert on the hosted project. Without it every bench call fails "ERPNext destination is not permitted".
# 3. run — e2e-local exports the local Supabase URL/keys from `supabase status` and takes the DB lock itself:
scripts/with-erpnext-lock.sh scripts/serve-functions.sh -- \
  scripts/e2e-local.sh --project=serial --workers=1 e2e/serial/AC-TSP- e2e/serial/AC-ENA-05 --reporter=line
# the expense posting journey (same settings; the bench account `Employee Advances - PSC` must be of type Payable):
scripts/with-erpnext-lock.sh scripts/serve-functions.sh -- \
  scripts/e2e-local.sh --project=serial --workers=1 e2e/serial/AC-EXP-140 --reporter=line
```
Bare `npx playwright test` behind `serve-functions.sh` throws at spec load ("SUPABASE_URL … required") — always go through
`e2e-local.sh`. A spec that finds the served lane up but incomplete names the missing setting. It cannot see a pair that is
set only for the served functions, so AC-ENA-040 names its pair when the function answers "credentials unresolved".
The served functions log to `/tmp/functions-serve.log`: a credential miss is logged without the pair's name, a
fault-seam refusal names the request host it compared — read that file before guessing. A sweep tick that dies with
`WORKER_LIMIT` / "CPU time hard limit reached" under host load (40+) has reproduced and vanished on re-run and on `main`
— treat it as a load transient, re-run when the box is quiet, and only then suspect the tick.

**Shared-resource hygiene:** this is the **second** shared Docker resource on this host (the local
Supabase stack is the first, locked by `scripts/with-db-lock.sh`). Money e2e against this bench must
hold BOTH locks — `scripts/with-erpnext-lock.sh` (task 0.5) is the dedicated mutex for this stack,
composed with `with-db-lock.sh` + `scripts/serve-functions.sh`:

```bash
scripts/with-db-lock.sh scripts/with-erpnext-lock.sh scripts/serve-functions.sh -- \
  npx playwright test e2e/AC-ENA-053-*
```

**ERPNext vendor payments: one in flight per bill.** A bill can have one ERPNext payment in flight at a time; a second
attempt is refused with "A payment for this bill is already in progress". A payment that never reached ERPNext frees its
bill by itself: one the purchase rules refused is marked failed at once, and a queued one never claimed within 15 minutes is
marked failed when the next payment for that bill arrives. Those two automatic releases are not retried automatically; a
person's retry of the same payment still works while no other payment holds the bill. A payment whose outcome is unknown
(claimed, then committing, committed or quarantined) is settled by the sweep, which adopts the ERPNext document or holds
the row. The one route that needs a person is a **held** payment: resolve it through the Admin-only `release_outbox_hold`
action (held to failed). The same payment then retries by itself and adopts the ERPNext payment if one exists — but the
automatic retry only happens within 24 hours of the command (`outbox_max_auto_age`, the sweep's automatic age limit), so
a failed payment older than that is never re-driven on its own and only a person's retry moves it. Before any manual
retry, check ERPNext for the payment first: if it already exists, the retry adopts it instead of paying twice. Do not
edit outbox rows by hand.

## Odoo 20 Community dev bed (#1504 prerequisite)

A stock `odoo:20.0` + `postgres:17-alpine` Docker Compose project (`pmo-odoo`), separate from the Supabase and
ERPNext stacks. Dev bed only, never CI. Localhost-only: Odoo on `127.0.0.1:8069` (ERPNext uses 8080); Postgres
is not published. Memory is capped (`odoo` 1.5 GB, `db` 512 MB; idle use is about 270 MB, `--workers=0`).
Throwaway credentials are generated into the untracked `.env.odoo.local` (gitignored); nothing secret is tracked.

```bash
scripts/with-odoo-lock.sh scripts/odoo-dev-bed.sh up      # start, seed the demo db (idempotent), mint a probe API key
scripts/odoo-dev-bed.sh status                             # containers + installed modules
node scripts/odoo-probe.mjs                                # run the API-claim probe (shapes only, no secrets)
scripts/odoo-dev-bed.sh down                               # stop (data kept)
scripts/with-odoo-lock.sh scripts/odoo-dev-bed.sh reset    # wipe volumes, reseed from scratch
```

Seeded modules (Community only): `purchase stock account project analytic hr_timesheet fleet maintenance` and
`l10n_id`; demo data off. A bot user's API key goes to `.env.odoo.local`. The first `up` takes several minutes
(image about 3.5 GB, module install about 2 min); later runs reuse the volumes.

**Shared local bed settings.** Bed settings are shared across worktrees on the machine. The bed helper
refuses to guess when separate pre-existing settings need reconciliation; `scripts/odoo-dev-bed.sh
--self-test` checks the sharing behavior. Keep all local credentials in machine-private configuration.

**Private run context (`scripts/odoo-bed/make-context.mjs`).** After the bed and local Supabase stack are
running, `node scripts/odoo-bed/make-context.mjs` writes a permission-restricted machine-local context for
the private test runner. The runner supplies the local bed and Supabase settings to the host test process;
browser runs also need the local served-functions authorization value in both the host and served runtime.
Keep secret values, secret names, and paths to private credential stores out of tracked files.

**Scoped bed checks (#2177).** Do not reset the bed or local database for these checks. The in-process
checks are the three setup cases in `external-connect/connect.odoo.bed.test.ts`,
`external-set-company/discovery.bed.test.ts` and `external-set-company/costAccount.bed.test.ts`, plus
AC-ODC-090 in `odoo-sweep/odooSweep.bed.test.ts`. AC-ODC-090 provisions and removes its own namespaced
organization, connection, project and account; it runs whenever the complete local bed and Supabase
context is available. AC-ODC-023 in that same file still depends on a separately prepared organization
and remains ignored when that dependency is absent.

The browser setup journeys are AC-ODC-080, AC-ODC-091, AC-ODC-093 and AC-ODC-094. Run only the approved
fragment, one worker at a time, using the private run context and the lock order below. AC-ODC-014 is a
separate serial journey; direct its trace and video to a private output directory when diagnosing it.
Use placeholders in local notes for runner arguments and credentials; do not copy private values or
secret coordinates into this public runbook. E2E skips remain governed by the e2e-skips guard, and tests
must not be gated on `CI`.

**Lock order, machine-global, outermost first: `odoo -> erpnext -> db -> test`.** `scripts/with-odoo-lock.sh`
(`PMO_ODOO_LOCK`, default `~/.pmo-odoo.lock`) shares the core in `scripts/lib/flock-run.sh`. Wrap `up`, `reset`
and any probe run (it creates and deletes records). The ERPNext example above lists db before erpnext; the
binding order is the one stated here.

For the exercised purchase-to-payment calls, an internal user with Purchase User, Inventory User, and
Accounting Invoice groups completed order confirmation, partial and complete receipts, a backorder wizard,
lot creation, revision, bill and payment posting, and reconciliation. Removing each app group separately
blocked an exercised operation. This is the smallest set tested on this bed, not a proof for every possible
customized installation; see the O2 findings below.

**Purchase-to-payment setup:** double validation must be off (`po_double_validation = one_step`) so an
order confirmation completes within the tested flow. Select the organisation's default payment journal from
the mirrored bank or cash journals that have an outbound payment method; Finance can choose another journal
for an individual payment. Odoo procurement money writes use the shared money outbox, including same-intent
recovery after a lost response.

**Background recovery (AC-OPP-062):** each eligible Odoo sweep tick runs bounded procurement recovery beside
revenue recovery and shares the tick's Odoo-call and time budgets. It reads the candidate set once, reserves
capacity before dispatch, rebuilds the recorded command and uses persisted composite facts where a recovery
probe needs them. The recorded actor is rechecked before any recovery reissue that could create a new Odoo
document. A uniquely proved document is confirmed and linked; ambiguous or conflicting probe evidence stays
held. Do not adopt a document by amount, vendor or date alone. The AC-OPP-062 sweep bed proves a lost
bill-post response is linked with exactly one Odoo bill for that command, an edited bill anchor remains held,
and a payment-create response lost after Odoo accepts it is recovered without allowing a second payment
intent for the same bill. Order, receipt and revision recovery are covered by unit tests, not this sweep bed.

**Held bill or order procedure:** an Admin reviews the held outbox command, its original PMO record and the
matching Odoo document, including the supplier, totals, order relationship and creation window. When the
intended Odoo document is clear, restore or correct its stock external identifier so the original command can
find it, then use the audited `release_outbox_hold` route and retry the original command. Keep the row held
when more than one document or owner could match; do not start a new intent to work around the hold. A row held as `committed-anchor-owned-elsewhere` was already committed in Odoo but
its document is anchored to a different PMO record: check which record owns the document before releasing.

**Held payment procedure:** only an Admin or Finance user other than the dispatching user may resolve a held
payment. Compare the candidate in Odoo with the bill, vendor, amount and bounded creation window; adopt only
after confirming the named payment is reconciled to that bill. Mark the payment absent only after searching
those same facts and repeating the search; then retry the original command. Leave the row held when the
evidence is inconclusive. These are scoped dev-bed results; release readiness remains the owner's call.

For the exercised customer-invoice and receipt calls (#1506 findings, research doc §10), an internal user with the
Billing group (`account.group_account_invoice`) completed invoice create and post, the register-payment wizard, line
reconcile, the credit-note wizard and the Coretax export. The stock external identifier (`ir.model.data`) read and
create additionally needed Access Rights (`base.group_erp_manager`). An API key for an internal-only user could not
exceed one day. Smallest set tested on this bed, not a proof for every customized installation.

**OWNER go-live check (O2 and O3):** Access Rights is an elevated grant on the service user. The owner confirms it
for the real Odoo before an org employs `procurement` or `revenue` under Odoo; the build does not block on it.

**Tax group names (O3):** the default sales tax is accepted only when its tax group is a PPN output group, matched on the group's English name (`Non-luxury Good Taxes`, `Luxury Good Taxes`, `Zero-rated Taxes`). Directory reads pin `lang=en_US`, so the service user's language does not matter. A group renamed in Accounting settings, or relabelled by an Odoo upgrade, is refused with the tax named, not guessed.

What the bed showed about the Odoo API, including where the research docs were wrong:
`docs/research/2026-10-31-odoo20-dev-bed-verification.md`.

## Observability & alerting (GTM item 3 — the floor)

Four pieces, each config-per-deployed-project (ADR-0047): a Telegram alert webhook, PostHog FE error
tracking, BetterStack uptime/status, and two PostHog dashboards. Code: `docs/specs/observability-floor.spec.md`
+ `observability-floor plan (2026-07-04, in git history)`.

### Telegram alert webhook — secrets + GUCs (per deployed project)

Function secrets on `telegram-notify` (1Password vault `AS`, per ADR-0047 — never committed):
```bash
supabase secrets set TELEGRAM_BOT_TOKEN=<bot token from @BotFather>
supabase secrets set TELEGRAM_CHAT_ID=<numeric chat id>
supabase secrets set HEARTBEAT_URL=<BetterStack heartbeat monitor URL>   # optional; no-op if unset
supabase functions deploy telegram-notify health
```
Postgres GUCs (same seam as `agent-dispatch`'s `app.settings.dispatch_url`, set via `ALTER DATABASE
... SET`, never in this repo):
```sql
ALTER DATABASE postgres SET app.settings.telegram_notify_url = 'https://<ref>.supabase.co/functions/v1/telegram-notify';
ALTER DATABASE postgres SET app.settings.service_role_key = '<service role key>';
ALTER DATABASE postgres SET app.settings.telegram_cooldown_seconds = '900';  -- optional, default 900
```

### Clock-in photo purge — secret and Vault rows (per deployed project)

The function `checkin-photo-purge` (migration 3093) deletes clock-in photos after 90 days. It needs one function secret and two Vault rows, all created by hand per project and never committed:
```bash
supabase secrets set CHECKIN_PHOTO_PURGE_SECRET=<random bearer secret>
supabase functions deploy checkin-photo-purge
```
```sql
select vault.create_secret('https://<ref>.supabase.co/functions/v1/checkin-photo-purge', 'checkin_photo_purge_fn_url');
select vault.create_secret('<the same secret>', 'checkin_photo_purge_fn_secret');
```
With either Vault row missing, the daily job fails with "clock-in photos are due for deletion" as soon as a photo is due, and the photos stay until the rows exist. After the setup, check `cron.job_run_details` for `checkin-photo-purge-tick`.

### BetterStack — monitors + status page checklist (AC-OF-012)

- [ ] Monitor 1: the deployed FE URL (Cloudflare Pages), HTTP check, expect 200.
- [ ] Monitor 2: `https://<ref>.supabase.co/functions/v1/health`, HTTP check, expect 200.
- [ ] Monitor 3 (heartbeat): create a BetterStack **Heartbeat** monitor; its ping URL becomes the
      `telegram-notify` `HEARTBEAT_URL` function secret above. Alerts if no ping arrives within its
      configured grace period (should exceed the 2-minute drain cadence, e.g. 10 min grace) — this is
      what surfaces a dead cron/alert path (FR-OF-021, closing the persistent-silence gap).
- [ ] A public status page built from monitors 1+2 (monitor 3 is internal-only, not on the page).
- [ ] On-call/notification target: the same Telegram chat (or the owner's email) per BetterStack's
      own notification config.

### PostHog dashboards (AC-OF-013, AC-OF-014) — no new events (LD-OF-008)

**(a) Org usage** — panels: weekly-active-users (distinct identified users, ≥1 event in trailing 7d);
top pages (`app_route_viewed` grouped by `route`); breakdown filter on `org_id`.

**(b) Agent activity/cost** — panels: per-builder event counts (the 9 typed builders:
`agent_panel_opened`, `agent_run_started`, `agent_run_completed`, `agent_run_errored`,
`agent_approval_shown`, `agent_approval_decided`, `agent_thread_resumed`, `agent_feedback_rated`,
`agent_compose_view_saved`); run completion rate (`agent_run_completed` / `agent_run_started`); error
rate (`agent_run_errored` / `agent_run_started`); approval funnel (`agent_approval_shown` →
`agent_approval_decided`); feedback rating split (`agent_feedback_rated` by `rating`); breakdown
filter on `org_id`; a text panel linking to the Ops-Admin usage view (GTM item 1c) captioned
"Authoritative $$ cost/margin lives in the Ops-Admin usage view — this dashboard shows activity
volume only, never monetary values (NFR-OF-PRIV-001)."

### Live-verify runbook (AC-OF-007, AC-OF-011, AC-OF-012, M-7)

1. **Telegram burst dedupe:** temporarily unset `OPENROUTER_API_KEY` on the deployed project, fire one
   `agent-chat` request (expect its 502), confirm within ≤ 2 min a Telegram message arrives in the
   configured chat. Fire 3 more requests within the cooldown window; confirm no second message
   arrives until the cooldown (15 min default) elapses.
2. **Health endpoint:**
   ```bash
   curl -i https://<ref>.supabase.co/functions/v1/health          # expect 200, {ok:true,...}
   curl -i -X HEAD https://<ref>.supabase.co/functions/v1/health   # expect 200
   curl -i -X POST https://<ref>.supabase.co/functions/v1/health   # expect 405
   ```
3. **FE exception capture:** in a deployed/demo build with analytics enabled, force a render throw
   (e.g. a temporary `throw new Error('test')` in a dev console), confirm a redacted exception appears
   in PostHog's Error Tracking UI within a minute, with no query string / token / PII in the message.
4. **Route event spot-check (M-7):** from a real browser against the deployed FE, navigate to any
   page and confirm an `app_route_viewed` event lands in PostHog's live events view (re-confirms
   existing analytics capture is still wired end-to-end, not a regression from this issue).

**Residual risk (M-8):** the BetterStack monitors and the two PostHog dashboards above are
reproducible-from-docs checklists, not regression-protected — no automated test fails if a monitor or
dashboard is later deleted. Accepted MVP residual (external SaaS, no CI runtime); this checklist +
per-deployed-project sign-off is the control.

## Prod migration state

⛔ **Do not read a number here as current.** Run these four commands for the live state:

```bash
git fetch -q origin && for b in production main dev; do \
  printf '%-11s %s %s\n' "$b" "$(git rev-parse --short origin/$b)" "$(git log -1 --format=%cs origin/$b)"; done
git rev-list --count origin/production..origin/main
git rev-list --count origin/main..origin/dev
scripts/prod-read.sh -c "select max(version) from supabase_migrations.schema_migrations"
```

This section keeps only the rules and the last dated snapshot.

**Snapshot 2026-10-09 (orientation only):** `production` == `main` == `97c00cf7` (**v0.17.0**, tag `v0.17.0`); cloud
DB at **`0282`** (`0262`–`0282` pushed 2026-10-09 under an explicit owner deploy instruction); all 24 edge functions
stamped `97c00cf7`. Earlier release history is in git log.

⚑ **After every prod push, run the hosted-grant sweep** (`scripts/ship-prod.sh` runs it) — hosted Supabase grants EXECUTE to `anon` and
`authenticated` on every `public` function by default; local Docker does not, so a local proof certifies
nothing about production. Query `has_function_privilege('anon'|'authenticated', oid, 'EXECUTE')` over
`prosecdef and prorettype <> 'trigger'` in `public`, diff against local, and **probe the hits with the anon
key** (`supabase projects api-keys -o json`, into a 600 file, never echoed): a `200` is the fact, the
catalog is the claim. 2026-09-07: the sweep found 37 vs 4 and a vault reader answering the public key;
closed by an emergency revoke + `0210`. Expected steady state: exactly the RLS helpers (`auth_org_id`,
`auth_role`, `is_active_member`, `org_feature_enabled`).

⚑ **The probe's table list comes from the checked-in denominator** (the fragment directory `scripts/isolation-probe-denominator.d/*.json`, unioned by `check-isolation-denominator.mjs --emit`; #612 item 1, #2589): `scripts/isolation-probe.sh` reads the `tables` of that union itself when `TABLES_JSON` is unset; an explicit `TABLES_JSON` must exactly match that array, including its reviewed expectations. `node scripts/check-isolation-denominator.mjs` (CI `pgtap` lane) keeps the union equal to the catalog; `--write` redistributes it across the fragments.

⚑ **After each deploy, run `scripts/post-deploy-probes.sh`**. It runs `scripts/second-org-smoke.sh`,
then `scripts/second-org-roles-smoke.sh`, then `scripts/isolation-probe.sh`, and prints one combined
pass/leak/probe-error/skip summary. Skips fail by default; use `--allow-skips` only when explicitly
accepting an incomplete probe run. The isolation probe's tenant A is the throwaway company "Separation test"
(id `a6120000-…-00a`, marked as a test company). `scripts/separation-company.sh` builds it from the made-up records
of `scripts/isolation-fixtures.sql` and refreshes it in production on every release, so a new table has its record.
Never aim at a client or demo company: write probes change tenant A if a leak exists. Nobody can sign in to the
company, its connections are marked as disconnected, and its emails, reports and automations are off.
Set `PROBE_A_DISPOSABLE=1` only for that company, and judge the run with `scripts/separation-company.sh judge <log>`.
Point `BASE` at `scripts/keep-open-proxy.mjs` for a hosted run: one open connection serves all checks, so the run ends
before the one-hour sign-in does.
The judge fails on a leak, on a check that could not run, on a missing company, and on more skips than the recorded
number. The skips left are kinds of record that the made-up data does not hold yet. Supply all inputs
through the invoking shell (or caller-owned mode-600 files exported into that shell), exactly as the
individual scripts do; the tracked runner does not load credential files or resolve credentials. The
first smoke proves a second-org Admin's core CRUD writes
land in that org; the per-role smoke walks day-one workflows; the isolation probe exercises cross-org
reads, writes and RPCs as a tenant-B user. Unit / pgTAP / e2e suites run inside the seed org, where the
wrong default is the right value; only a second-org caller proves the stamp/trigger-order class
(`0212`, `0213`, `0215`). Locally the same lens is `E2E_SECOND_ORG=1 scripts/e2e-local.sh` — it moves
the seed org to another id after reset and runs the portfolio as that org.
⚑ **Third probe, per role (2026-09-12): `scripts/second-org-roles-smoke.sh`** — RIS's day one is four non-Admin
roles touching every workflow (`OD-RIS-1`), and the Admin-only smoke cannot see a role-gated path. It signs in
as the test org's Admin, rotates the passwords of four standing role fixtures (`smoke-pm` / `smoke-engineer`
/ `smoke-finance` / `smoke-executive` `@example.com`, created once through the Admin's own `profiles` insert;
the Engineer reports to the PM), then walks each role's journeys exactly as the app does — win a deal (value
witnessed by the Admin, won by the PM), work order → issued (value confirmed by the Admin, SoD), budget →
activated, procurement → requested → approved by Finance + a quotation, meeting + attendee + minutes + action
task + sub-task + dependency, document → issued, timesheet → submitted by the Engineer → approved by the PM,
incident report, sales invoice + incoming payment, the Executive dashboards. 81 steps, every write asserted
to land in the caller's org. Money and approval records have no DELETE grant and stay in the test org with
the project that owns them (one project per run); the rest is deleted. Needs `SERVICE` (service role) ONLY
for the GoTrue admin password rotation. The tracked combined command runs all three probes in order.

When a migration adds a table, give tenant A one row for it in `scripts/isolation-fixtures.sql`, with parents that exist. CI builds and loads the throwaway company and fails when the table has no row.

`scripts/isolation-proof.sh` runs in CI on the local stack. It runs the table probe, and then three more checks. Each has its own minimum count.

| Check | List comes from | What to add for a new one |
|---|---|---|
| Files in every storage bucket | `storage.buckets` | A path in `scripts/isolation-access.sql` |
| Server functions | The folders in `supabase/functions` | An entry in `scripts/isolation-server-calls.json`: its calls, `secret` when only the server may call it, or `none` with the reason |
| Database functions that run with the owner's rights | The database catalog | Nothing. When the run says that it cannot judge the function, give company A a row or a setting that lets the call reach its rule |

The migration-0023 immutability bug (PR #79 edited an already-prod-live migration) was **fixed in PR #80**:
0023 restored byte-identical to its #74 content, the committed-spend RPC moved to a new **0026**, plus
**0027** (dashboard at-risk `>=` boundary). **Rule going forward (binding):** once a migration is pushed to
prod it is IMMUTABLE — any later change to a function/view/policy goes in a NEW forward migration (RPCs are
`create or replace`, so trivially re-appliable). Push order: **DB first (`db-push-prod.sh`), then promote the
FE** (`git push origin main:production`) — the old FE ignores new RPC columns, so DB-ahead-of-FE is safe.

## First-time prod (cloud) deploy

```bash
# 1. Store the secret in 1Password (vault AS, item pmo-supabase-prod, field URL = Direct or Session-pooler URI, port 5432 — NOT 6543).
scripts/db-push-prod.sh --check                  # confirm 1Password + DB reachable
# 2. Apply the schema:
supabase login
supabase link --project-ref <cloud ref>          # links this repo to the cloud project
scripts/db-push-prod.sh                           # typed 'prod' confirm → migrations applied
# 3. (cloud = prod, so NO demo seed.) For a clickable demo with login users, test on LOCAL instead:
#    supabase start && supabase db reset
```
Then dashboard → **Settings → API** → copy the URL + anon key into the frontend host's env vars (+ `VITE_APP_ENV=prod`).

## Seeding prod — demo-deploy posture (`scripts/db-seed-prod.sh`)

> The default rule is **never seed prod**. It is overridden *only* while the Cloud project is a **public
> demo showcase** (`VITE_DEMO_MODE=true`; the login page already advertises the `acme.test` creds). When
> prod becomes a real tenant with real data, **delete `db-seed-prod.sh`** and never demo-seed again.
> Under ADR-0101, the demo seed cannot be applied to a project that holds client organizations.

The standard promote (owner-gated). Per ADR-0042 a promote also **cuts a version** — bump
`CHANGELOG.md`/`package.json`, then tag `vX.Y.Z` on the promoted commit with the deploy manifest:
```bash
# 0. RELEASE: pick the bump (ADR-0042 §2), update CHANGELOG.md + pmo-portal/package.json
node scripts/check-edge-fn-pins.mjs   # 0b. EDGE-FN PINS: must report 0 advisory (a pin behind latest is
                                      #     a report; an advisory is a blocker). Cadence: docs/runbooks/edge-fn-pins.md
                                      # 0c. OLD CLIENTS: if a migration in this release contracts (removes or changes) a function,
                                      #     column or policy that an older installed app calls, build the frontend with
                                      #     MIN_CLIENT_BUILT_AT=<ISO time at or before this build starts — the client stamps
                                      #     build start; /version.json stamps build end> so older clients update at next open
                                      #     (docs/specs/installed-app-file-cache.spec.md). Otherwise leave it unset.
                                      #     How an update reaches an installed app: it downloads in the background; it applies
                                      #     when the person taps the notice or at the next open, never over unsaved edits.
                                      #     A client older than 7 days or older than MIN_CLIENT_BUILT_AT is moved on its own.
scripts/db-push-prod.sh            # 1. DB: apply pending migrations (typed 'prod')
scripts/stamp-edge-fns.sh --project-ref <ref>   # 1b. ALL edge functions, SHA-stamped (secrets set once)
scripts/db-seed-prod.sh            # 2. demo data (typed 'prod-seed') — demo-deploy only
git push origin "$(git rev-parse origin/main)":refs/heads/production   # 3. FE: push the REMOTE main tip (a stale local main pushes nothing)
git tag -a vX.Y.Z <sha> -m "…" && git push origin vX.Y.Z   # 4. tag the release
# 5. TICKETS: GitHub does not close a ticket when its pull request merges to dev. vA.B.C is the release that was live before.
node scripts/shipped-open-tickets.mjs vA.B.C vX.Y.Z           # 5a. only lists the shipped tickets that are still open. Read the list:
                                      #     a ticket that was reopened on purpose is on it too.
node scripts/shipped-open-tickets.mjs vA.B.C vX.Y.Z --close   # 5b. comments on every listed ticket and closes it. If one must stay
                                      #     open, close the others by hand instead.
```

### Cross-boundary frontend/edge-function changes (DD-DEPLOY-1)

Use **expand-then-contract**: add and deploy a new frontend route before any edge function redirects to it;
keep the old contract accepted until the frontend that stopped using it is live; remove the old contract only in
a later promote. No fixed deploy order is safe in both directions, which is why ordering alone was rejected in
favor of expand-then-contract compatibility.

**`seed.sql` conflict gotcha (binding):** the seed's inserts are `on conflict (id) do nothing`, which does
**not** catch a `(org_id, code)` unique-key collision. If prod already holds demo data from an **older
seed with a different id scheme** (real incident 2026-06-16: prod had `d0…`-id projects, current seed uses
`41…`), a re-seed errors mid-run and leaves a **partial overlay**. The clean fix is a **truncate + fresh
reseed** (only demo data is touched; `organizations` + `pipeline_stage_config` + doc counters + the demo
`auth.users` are migration-/stable-id-owned and preserved):
```sql
TRUNCATE budget_line_items, budget_versions, companies, contacts, crm_activities, incident_reports,
  procurement_documents, procurement_invoices, procurement_items, procurement_quotations,
  procurement_receipts, procurements, profiles, project_documents, project_milestones, projects,
  task_dependencies, tasks, timesheet_entries, timesheets RESTART IDENTITY CASCADE;
-- then re-run scripts/db-seed-prod.sh
```

## Operator runbook

See [`docs/operator-runbook.md`](operator-runbook.md) for the inventory of rare cross-organization/platform acts and the RIS provisioning sequence. Keep this document as the environment and deployment reference.

## Provisioning an Operator (per client) — ADR-0049 / FR-OPR-003

The **Operator** is a platform-level grant (the vendor operating PMO), NOT a 6th `user_role`. It
lives on `platform_operators(user_id)` (RLS forced; one SELECT policy, no write policy —
append-only-by-omission). There is no in-app Operator-of-Operators affordance in v1; an Operator is
provisioned against a real project's cloud DB via service-role `psql` (the same path the local
`seed.sql` §U uses for the staging/demo Operator `operator@pmo.test`). Out-of-band, set a strong
password for the auth user after creating it.

```sql
-- 1. auth user (GoTrue). Set email_confirmed_at so they can sign in; set a bf password out-of-band.
insert into auth.users
  (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
   raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
   confirmation_token, recovery_token, email_change, email_change_token_new,
   email_change_token_current, reauthentication_token)
values
  ('00000000-0000-0000-0000-000000000000', '<a fresh uuid>',
   'authenticated','authenticated','<operator@example.com>',
   crypt('<strong-password>', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', '');
-- 2. a profiles row (role 'Admin' for shell access; org_id = the client's single org).
insert into profiles (id, org_id, full_name, email, role, title)
  values ('<same uuid>', '<the client org id>', '<Name>', '<operator@example.com>', 'Admin', 'Platform Operator');
-- 3. the platform grant (service-role/psql ONLY — never any client API).
insert into platform_operators (user_id) values ('<same uuid>');
```

`is_operator()` (plain `SECURITY INVOKER`) resolves `true` only under an Operator's own JWT (their own
`platform_operators` row is visible via the SELECT policy); every Operator power is re-asserted
server-side by the security-definer RPCs (`admin_set_user_status`, `operator_grant_credits`,
`operator_toggle_feature`, `operator_usage_summary`, `operator_list_orgs`).

## Creating an org (Operator) — `operator_create_org`, DD-ORG-1 / #484

> For onboarding an organization into the shared multi-tenant project, use `pmo org add` (see [docs/runbooks/pmo-cli.md § 1](runbooks/pmo-cli.md#1-seed-a-new-client-organization)); the direct RPC sequence below remains the bootstrap reference for a new project's first organization.

**There is no UI and no hand-written `insert into organizations`.** Org creation happens ~3× in a
deployment's life, and the list of companion rows a new org must carry keeps growing, so it lives in
ONE guarded RPC instead of in an operator's memory. `authenticated` holds **no INSERT on
`organizations`** — this RPC is the only write path.

```
operator_create_org(p_name text, p_admin_user_id uuid, p_admin_full_name text, p_default_currency text)
  -> uuid   -- the new org id
```

It creates, **in one transaction**: the `organizations` row · its `default_currency` (ISO-4217
alpha-3, **required** — omitting it is a hard error, never a silent `USD`) · the org's **first Admin
membership** (a `profiles` row, role `Admin`, status `active`). The Admin's email is read from
`auth.users`, never passed in, so `profiles.email` cannot diverge from GoTrue on day one.

**Prerequisites**

1. A live platform Operator on the target deployment (previous section). ⚑ **This RPC cannot
   bootstrap the FIRST org in a brand-new project** — there is no Operator yet. Use the provisioning
   path (`scripts/provision-client.sh`) for that; use this RPC on a deployment that already has one.
2. The first Admin's **auth user must exist already**, and must have **no profile yet** (a user who
   already has one belongs to an org, and DD-ORG-2 forbids moving them — offboard + reinvite
   instead). Create it with the Auth Admin API / `supabase auth-admin invite`, then take its uuid.

**Invoke** — as the Operator, through the authenticated PostgREST RPC path:

```bash
curl -sS -X POST "$SUPABASE_URL/rest/v1/rpc/operator_create_org" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer <the OPERATOR's access token>" \
  -H 'Content-Type: application/json' \
  -d '{"p_name":"<Org display name>",
       "p_admin_user_id":"<the auth.users uuid from step 2>",
       "p_admin_full_name":"<the Admin's name>",
       "p_default_currency":"<ISO-4217, e.g. IDR>"}'
```

**Errors are loud on purpose:** `42501` not an active Operator · `23503` unknown admin user ·
`23505` org name already taken (one organization per name, compared ignoring letter case and spacing,
held by a unique index), or that user already has a profile · `P0001` a required argument was
blank · `23514` a malformed currency. Every one of them leaves **nothing** behind — the org and its
Admin commit together or not at all.

**Interim Operator invocation from a DB session (used 2026-09-08 for the first real org, per DD-ORG-1's
"interim operator SQL must be written down").** When the only Operator cannot mint an access token at the
keyboard, run the same RPC in a `psql` session on the prod URL with the Operator's identity in the JWT
claims — the RPC's own `is_operator()` / active-member checks still run, and the audit row carries that
Operator as actor. ⚑ Execute the create **exactly once**: put `\gset` on the SAME line as the `select`
(no trailing `;`) — a bare `\gset` on its own line re-runs the previous query, the duplicate raises
`org_name_taken`, and under `ON_ERROR_STOP` the whole transaction rolls back.

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"<operator auth.users uuid>","role":"authenticated"}';
select public.operator_create_org('<name>', '<admin uuid>', '<Admin full name>', 'IDR', 'id', 'id-ID', 'Asia/Jakarta') as org \gset
select public.operator_set_org_lifecycle_state(:'org', 'live');   -- DD-RIS-1: stamp at creation
commit;
```
Then prove the guard before data lands: `select public.assert_org_destroyable('<org>')` must raise
`org_not_destroyable`. The Admin's auth user comes from `POST /auth/v1/invite` (service key) beforehand.

**Companion setup follows the shipped RPCs.** Organization locale defaults and lifecycle state use
their supported RPCs. ERPNext Company selection in Integrations establishes the set-once crossing
boundary in `external_org_bindings.activated_at` through `activate_external_binding`; no manual
organization epoch write is part of provisioning. The creation contract is recorded in
`supabase/migrations/0192_operator_create_org.sql`.
Proof: `supabase/tests/operator_create_org.test.sql` (`AC-ORG-001..013`).

## Production auth configuration (per-client Supabase Cloud project — owner-gated)

> Binding source: `docs/specs/auth-production-floor.spec.md` §7 (NFR-AUTHF-CONF-001…008). This is a
> **runbook**, not code — it mutates a live Supabase Cloud project per client (ADR-0047) and is an
> **owner checkpoint at client provisioning**. The Operator completes 7.1–7.6 as the final auth step of
> "add org"; record completion against the client's registry row below. **No domain or secret is
> committed** (D-AUTHF-2). Cloud SMTP is configured differently from local (§7.1a local TOML `env()`
> vs §7.1b cloud dashboard literal key).

### 7.1 SMTP via Resend
The Resend API key lives in the 1Password client vault (vault `AS` pattern); the sender domain is
**verified in Resend**, not in this repo (D-AUTHF-2). **Never commit the key.**

- **7.1a Local dev** — `supabase/config.toml` `[auth.email.smtp]` supports `env(RESEND_API_KEY)`
  substitution. Kept commented in the committed template so local dev keeps using the Inbucket testing
  server on :54324 (the auth e2e depends on it). To test real SMTP delivery locally: uncomment the block,
  set `RESEND_API_KEY` in `.env`, `supabase stop && supabase start`.
- **7.1b Cloud project — dashboard Auth → SMTP Settings (LITERAL key, NOT `env()`).** GoTrue SMTP on a
  Supabase Cloud project is configured in the dashboard; the dashboard does NOT accept the `env(...)`
  form — the **literal** API key goes in the SMTP password field. `supabase secrets set RESEND_API_KEY=…`
  configures **edge-function** secrets and does NOT configure GoTrue SMTP; do not use it for this step.
  1. Retrieve the key from 1Password (vault `AS`): the `re_…` secret for this client.
  2. Dashboard → **Authentication → SMTP Settings** → enable **Custom SMTP**.
  3. Enter: Host `smtp.resend.com`; Port `465` (or `587` per Resend docs); Username `resend`;
     **Password = the literal `re_…` API key from 1Password** (paste directly — no `env()` wrapping);
     Sender email = `<sender-address>@<verified-domain>`; Sender name = `<Product or Org name>`;
     Minimum interval per the project's needs.
  4. **Save**, then send the dashboard **test email** and confirm receipt.

### 7.2 Redirect allowlist (Auth → URL configuration)
- `site_url` = the client's deployed **HTTPS** Cloudflare Pages URL (e.g. `https://<client>.<host>`).
- `additional_redirect_urls` = the same HTTPS origin (covering `/login`, `/update-password`).
- No `localhost`, no `http`, no wildcard, no second origin (NFR-AUTHF-CONF-003).

### 7.3 Auth toggles
(source list: `docs/specs/auth-production-floor.spec.md` §7.3)
- `enable_confirmations = true` (email confirmation required) — NFR-AUTHF-CONF-004.
- `enable_signup = false` (invite-only — GTM item 1a issues all users) — NFR-AUTHF-CONF-004.
- `enable_anonymous_sign_ins` stays `false`.
- `minimum_password_length` / `password_requirements` ≥ local template (`>=10`, `lower_upper_letters_digits`).
- `secure_password_change = true` — does not affect the recovery/invite flow (those sessions are freshly token-authenticated).

### 7.4 Rate-limit & captcha (Auth → Rate limits / Auth → Captcha)
The reset/confirm/invite endpoints this issue exposes are the primary abuse surface. Two distinct knobs
(both verified against the committed `supabase/config.toml` comments):
- `[auth.rate_limit] email_sent = 2` — **per-hour email count cap** (the `config.toml` comment reads "Number
  of emails that can be sent per hour"). Intended production value **`2`** (mirrors the committed template;
  tune per client). Bounds overall volume from the reset/confirm/invite endpoints.
- `[auth.email] max_frequency = "60s"` — **per-address minimum-seconds throttle** (the `config.toml` comment
  reads "Controls the minimum amount of time that must pass before sending another signup confirmation or
  password reset email"). Intended production value **`"60s"`** — one reset/confirm/invite email per address
  per minute, tighter than the dev template's `"1s"`; the **primary per-address** abuse lever (tune per
  client).
- `[auth.captcha]` — enable (hCaptcha / Cloudflare Turnstile per the project) for production once the
  provider keys are provisioned; `enabled = true` + `provider` + the secret/site-key pair is a per-client
  provisioning value (**no key committed**). Intended production value: **enabled**.
- **Rate-limit-vs-enumeration interaction (D-AUTHF-7, NFR-AUTHF-SEC-001):** a sender who is rate-limited
  learns the endpoint was hit repeatedly for that address — a side channel distinct from the client-rendered
  message parity the app controls. The app cannot eliminate this (server-side), so the client keeps the
  rendered notice constant (FR-AUTHF-013) and treats a rate-limit response the same as other transient
  errors from the user's point of view; `email_sent` (hourly cap) + `max_frequency` (per-address throttle)
  + captcha bound the leakage rate.

### 7.5 Seed-credential hygiene (real client projects only — not staging/demo)
- Rotate or disable the `Passw0rd!dev` / `admin@acme.test` user.
- **Do not run** `scripts/db-seed-prod.sh` or `supabase/seed-admin.sql`.
- **Do not set** `VITE_DEMO_MODE=true` on the client's CF Pages environment (the login demo panel must not
  appear) (NFR-AUTHF-CONF-005, FR-AUTHF-060).

### 7.6 Table exposure

> **⚠ BLOCKING FINDING (2026-07-04, implementer — auth-production-floor Slice 5, NOT yet resolved).**
> `auto_expose_new_tables=false` is the correct target state (NFR-AUTHF-CONF-006), but **activating it
> locally (`supabase/config.toml`, then `supabase db reset`) strips every DML grant
> (SELECT/INSERT/UPDATE/DELETE) for `authenticated`/`anon` on ALL 44 `public` tables** — confirmed via
> `docker exec supabase_db_pmo-portal psql … information_schema.role_table_grants`: 0/44 tables retain
> any `authenticated` DML grant with the flag active vs 44/44 with it left at the (soon-retired) implicit
> default. Root cause: **no migration in this repo issues an explicit `GRANT`** on any `public` table to
> `authenticated`/`anon` — every table has always relied on the implicit auto-expose default that this
> NFR turns off. Reproduced end-to-end: `e2e/AC-AUTH-005.spec.ts` (pre-existing, unrelated to this issue)
> passes with the flag commented and fails with `permission denied for table profiles` with it active, on
> an otherwise-identical `db reset`.
>
> **This means activating `auto_expose_new_tables=false` — locally OR on any Supabase Cloud project,
> including via this exact runbook step — breaks the ENTIRE app** (every table read/write) until a
> companion migration explicitly `GRANT`s the needed DML to `authenticated` (and `anon` where relevant)
> per table. That is a cross-cutting, security-relevant schema change requiring per-table review (some
> tables may deliberately want narrower grants than a blanket `GRANT ALL`) — **out of scope for a single
> implementer task; needs Director/security-auditor design.** `supabase/config.toml`'s
> `auto_expose_new_tables = false` line is committed **commented** (not activated) pending that follow-up;
> see the implementer's final report for the reproduction steps. **Do not activate this line — locally or
> on a client project — until the companion GRANT migration ships and is verified.**

- `auth.auto_expose_new_tables=false` on the cloud project (Data API settings) — opted-in in the committed
  `supabase/config.toml` (NFR-AUTHF-CONF-006) **once the companion GRANT migration above ships**.

### 7.7 Provisioning sign-off
The Operator (glossary) completes 7.1–7.6 as the final step of new-client provisioning (ADR-0047: this *is*
the "add org" operation's auth step). Recorded against the client's registry row in `## Registry` above.

## Microsoft (Entra ID) OAuth provider — optional, per client

> Companion to the auth runbook above (kept outside the spec-numbered §7.1–7.7 checklist — those numbers
> are pinned by `docs/specs/auth-production-floor.spec.md`). Enables the LoginPage "Continue with
> Microsoft" button (Supabase provider `azure`). One **multi-tenant** Entra app registration serves all
> clients (registered in the vendor tenant; NEVER per-client registrations — the Supabase Azure provider
> takes exactly one client id). Skip this section entirely for clients not using Microsoft sign-in.

- **Entra app registration (vendor tenant, once):** supported account types = *multiple organizations*
  (multi-tenant). Redirect URIs (platform **Web**): the cloud callback
  `https://<project-ref>.supabase.co/auth/v1/callback` + local `http://localhost:54321/auth/v1/callback`
  (Entra only accepts plain-http for `localhost`; the local stack pins that exact form via
  `[auth.external.azure] redirect_uri` in `supabase/config.toml`). Client secret expiry (max ~2y) goes in
  the ops calendar — an expired secret is an app-wide login outage for this method.
- **Cloud project — dashboard Authentication → Sign In / Providers → Azure:** enable; paste the
  Application (client) ID + a current client secret (LITERAL values, same stance as SMTP §7.1b); Azure
  tenant URL = `https://login.microsoftonline.com/common` (multi-tenant). Secret lives in 1Password
  (vault `AS` pattern); never committed.
- **Local dev:** `supabase/config.toml` `[auth.external.azure]` is committed **disabled**; to test
  locally set `SUPABASE_AUTH_EXTERNAL_AZURE_CLIENT_ID` / `SUPABASE_AUTH_EXTERNAL_AZURE_SECRET` in `.env`,
  flip `enabled = true` (do not commit the flip), `supabase stop && supabase start`.
- **Authorization is unchanged:** OAuth is an authentication method only — org membership still comes
  from the invited `profiles` row + RLS; Supabase links the Microsoft identity to the existing user by
  verified email. `enable_signup = false` (§7.3) keeps uninvited Microsoft users out; a signed-in
  Microsoft user with no `profiles` row hits the standard profile-error gate, not data.
- **Unverified-publisher caveat (pre publisher-verification):** until the vendor tenant completes
  Microsoft publisher verification, client-side *user* consent may show "needs admin approval" under
  default Entra policies — the client's M365 admin grants org-wide **admin consent** once (standard
  flow; disclose the "unverified" label upfront).

## Self-hosted (Docker/VPS) later

Just another target: `supabase db push --db-url postgres://…@your-vps` (store that URL in 1Password too, add a
`supabase/op.selfhost.env` coordinate file + a push script mirroring the prod one). Migrations + the auth seed
are portable; you own the JWT secret, backups, and upgrades.
