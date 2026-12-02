# Spec: the shared measurement contract (route registry, timing, cohorts, release, volume)

One contract for every app measurement: what a route is called, what an event carries, how a page
open is timed and bucketed, how releases and cohorts are compared, and what fits inside the free
allowance. Written so the route-map worker (`perf/1201-work-order-reads`), the slow-open attribution
worker (`feat/1201-slow-open-attribution`) and the remaining PostHog slices build one vocabulary,
not three.

- **Grounds:** #3300 (the contract ticket — carries the Director decision this spec declares),
  #3295 (slow-open attribution + release coverage), #3277 (the page hierarchy the names follow),
  #3298/#3299 (verified live signals), `docs/runbooks/posthog-operations.md` § Interpreting
  performance and availability, `docs/analytics-events.md`, ADR-0042 (release id), ADR-0096
  (server vs consent-gated analytics), and the two running workers' branches read on 2 Dec 2026
  (`origin/perf/1201-work-order-reads` route-table approach; `origin/feat/1201-slow-open-attribution`
  commit `c8e26c472` — read attribution, release re-stamp, `slow-opens.mjs`), and the Director's
  decision draft `docs/private/build-1215/overnight-1129/OBS-decisions-draft.md` (§2 #3300 — the
  measure register, the alert-slot ledger, the probe contract this spec adopts; its gate
  vocabulary G-A…G-F is the owner-gate language used across the observability map).

## 0. Director decision (recorded on #3300, 1 Dec 2026)

> The contract is declared **over the signals we already send**, with an **external probe as the
> availability oracle**. Before it: every app route gets its own analytics name (today most routes
> fall under one `unknown` bucket) and every event carries its release (#3295). Alerts within the
> free budget: background jobs, money actions, probe stale or failed, sustained capacity, and slow
> page opens (#3295).

This spec does not replace the owners of those signals — it names the contract they must satisfy
and the acceptance that proves it. **Seams owned by other workers, not this slice:**
`pmo-portal/src/lib/analytics/route.ts` (route-map worker, `perf/1201-work-order-reads`); the
slow-open event in `useRouteFirstData.ts` and `openAttribution.ts` (attribution worker,
`feat/1201-slow-open-attribution`); availability-probe events (probe worker, #3306); database and
capacity metrics relay (#3304); server jobs / ERP outcomes / error ops / logs (#1532 S2–S4, S7).
Changes needed in those seams are requested, not made here (§12).

## 1. Problem and job story

A slow or failed page open in production cannot be attributed: a third of events carry no release,
most routes share one `unknown` name, and there is no agreed way to say "release X made route Y
slower for 3G phones". Operators comparing dashboards cannot tell a real regression from a naming
or sampling artefact. The job story: **when a page open is slow, times out or fails, the operator
names the route, the release, the cohort and the reads involved in under five minutes, from
PostHog alone, without asking a builder to re-derive it.**

## 2. Scope

**IN:**
- The **measurement registry**: one declared schema for `nav_group`, `module`, `page_type`,
  `section`, the dimensions `scope` / `view` / `layout`, and `panel_context`; plus the canonical
  route-pattern shapes that feed them.
- Canonical route shapes and the route-inventory acceptance (every served route has its own name;
  new HR, Materials and task routes included; SPK and project sections addressed).
- The **stable query-name** contract for read attribution (`openAttribution.queryName` vocabulary).
- The **release stamp** contract (`release` super property surviving `posthog.reset()`; source-map
  join; null-release coverage gate).
- **Timing semantics**: one first-open event per navigation; settle rule; `cold`/`warm`;
  foreground/background; offline/paused; timeout and abandonment bucketing; "query settling, not
  paint" labelling.
- **Cohorts, percentiles, low-volume handling**: comparison axes, sample-count discipline,
  percentile definitions, low-volume suppression, the over-10 s definition.
- **Event volume**: per-navigation event budget and the free-allowance check.
- The **availability-oracle slot**: what the external probe must emit and what "stale" means, so
  the probe worker (#3306) can fill it.
- The **alert allowance**: the five alert slots of the Director decision mapped onto PostHog's
  free-tier alert cap.

**OUT (owned elsewhere, named so nobody re-derives them):**
- The route-map implementation and its tests (`route.ts` — route-map worker).
- The read tracker, error classes and the `slow-opens.mjs` report (attribution worker).
- The probe runner itself (#3306), database/capacity relay (#3304), tracing boundaries (#3305).
- Service commitments or incident-response promises (#3301 — owner-only).
- Web vitals, RUM paint metrics, any new SDK product (an assumed follow-up, not this contract).

## 3. Domain terms (match `docs/glossary.md` / #3277)

| Term | Meaning |
|---|---|
| **Nav group** | Top sidebar grouping per #3277: Delivery, Sales, Finance, My work, HR (+ Administration, Auth). A grouping, never a route segment. |
| **Module** | One kind of work with all its pages (Projects, SPK, Stock, Equipment…). Can be switched off per organisation (entitlement). One module per route. |
| **Page type** | `list`, `record`, `form`, `dashboard` — all at one level (#3277). |
| **Section** | A part of a page with its own address (a tab is a section). Published as the existing safe `tab_id` token (`SAFE_TAB_ID`). |
| **Collection / line list** | #3277's two kinds of list; a collection's rows open their own record. |
| **Scope** (dimension) | Which records the list shows (`all`, `project`, `spk`, `crew`…). Nested scopes are tokens, never ids. |
| **View** (dimension) | A named setup: `all`, `mine`, `saved`. **Never the saved view's name or id** (free text / record id — forbidden). |
| **Layout** (dimension) | `table`, `board`, `calendar`, `cards` — how a collection renders. |
| **Panel context** | `page` (the record's real page) or `panel` (the quick-look side panel, #3277 rule 8). |
| **Read name** | A stable, publishable name for a react-query key (`openAttribution.queryName`): head token + optional qualifier. |
| **Release** | The 7-char commit id (`__GIT_SHA__`), same id the source-map upload uses. |
| **Temperature** | `cold` = first navigation of a page load; `warm` = afterwards. Never a cache claim. |
| **First open** | One `route_first_data` per navigation: query settling after navigation — **not** paint or guaranteed usable content. |

## 4. The measurement registry

**MR-1 (schema).** The registry is one declared table (the route-map worker's
`ROUTE_PATTERNS` shape is the accepted form) with one entry per served route and exactly these
columns:

| Field | Type | Rule |
|---|---|---|
| `segments` | string list | App.tsx's path segments verbatim; `:id`-shaped segments are params. |
| `route` | string | The published pattern, built from the canonical shapes (§5). |
| `module` | enum token | One of the shipped modules (lowercase, `[a-z-]`); `auth`, `dashboard`, `administration`, `views` are modules too. Never `unknown` for a served route. |
| `nav_group` | enum | `delivery` \| `sales` \| `finance` \| `my-work` \| `hr` \| `administration` \| `auth`. |
| `page_type` | enum | `list` \| `record` \| `form` \| `dashboard`. |
| `sections` | token list | Route-addressed sections (tabs), each matching `SAFE_TAB_ID`; empty when the route has none. |
| `default_scope` | token | The scope the route opens with (`all`, `project`, `spk`, …). |

**MR-2 (dimensions ride events, not routes).** `scope`, `view`, `layout`, `panel_context` are
**event properties** captured where the state lives (the list block, the record shell), never
derived from the URL, and each is a fixed-vocabulary token (§3). A saved view is published as
`view: 'saved'`; its identity never leaves the browser.

**MR-3 (single source).** `routeAnalyticsForPath` remains the only place a path becomes
analytics names; the registry table and `KNOWN_*` sets it compiles from are the only
allowlists. Facade helpers consume its result — no call site invents a `route` or `module`
string (the existing typed builders already enforce this for events).

**MR-4 (panel opens).** When a record opens in the side panel (`panel_context: 'panel'`), the
navigation is still one open of the **underlying route**; the panel adds `panel_context` to the
event, not a second route identity.

## 5. Canonical route shapes

Per #3295's naming comment, every route pattern is exactly one of:

1. `/<module>` — a list or hub (e.g. `/projects`, `/work-orders`, `/finance`).
2. `/<module>/:id` — a record page (the param name documents the entity; the **id never leaves
   the browser**).
3. `/<module>/:id/<section>` — a record's addressed section/tab (`/projects/:projectId/:tab`,
   `/procurement/:procurementId/:tab`).
4. `/<module>/<literal-tail>` — a named non-record page one level deep (`/expenses/new`,
   `/stock/setup`, `/equipment-plans/settings`, `/administration/:section`-style second segments).
   Literal tails are a bounded allowlist (`new`, `edit`, `settings`, `print`, plus named pages) —
   published verbatim only while they match `SAFE_TAB_ID`; a record id in a tail position is
   replaced by `:id` (or `unknown_section` where the worker's shape says so).

Anything else — a path no screen serves, an unmatched depth — publishes `route: '/unknown'`,
`module: 'unknown'`. `/unknown` is a **defect signal, not a bucket**: after the route-map worker
ships, its share must fall under the AC-MC-002 threshold (§9), and a new route adds one registry
line in the same change that adds the route.

**Route inventory to map (owner acceptance #3300):** the registry must carry, at minimum —
HR: `/leave`, `/crews`, `/administration/people`, `/administration/clearance/:personId`;
Materials: `/material-requests` (+ `/:requestId`, `/:requestId/edit`, `/:requestId/delivery-note`,
`/new`, `/settings`), `/master-data/:kind`, the `/stock/*` family;
tasks: `/my-tasks` and the task record/section routes task pages serve;
SPK: `/subcontract-certificates` and `/subcontract-certificates/:certificateId`;
project sections: `/projects/:projectId/{overview,contract,orders}` and `/:tab`;
work orders: `/work-orders`, `/work-orders/:id`, `/work-orders/:id/material-completion`.
(Inventory swept from `App.tsx` route config, 2 Dec 2026.)

## 6. Stable query names (read attribution)

**QN-1.** A read is published only as `queryName(queryKey)`: the key's head token if it matches
`^[a-z][a-z0-9_-]{0,47}$`, optionally joined with a second-segment **qualifier from the fixed
allowlist** (`all, bindings, count, detail, health, list, options, rows, setup, summary`). No id,
no uuid, no record value, no URL, no free text; anything else is `unnamed`.

**QN-2.** Every data hook names its query key with such a head token. `unnamed` is a defect with
the same standing as `/unknown`: the attribution worker's report (and AC-MC-003) bounds it.

**QN-3.** Payload bounds are part of the contract: a bounded list each for slowest / pending /
failed reads, list length caps, and `pending` (still fetching, or `paused` offline) never reported
as an error class. (The attribution worker's `openAttribution.ts` owns these values; this spec
fixes that they are contractual, not incidental.)

## 7. Release stamps

**RS-1.** Every browser event — app events and SDK-owned (`$exception`, web vitals, survey
events) — carries `release = __GIT_SHA__` as a super property.

**RS-2.** The stamp **survives reset and relogin**: `posthog.reset()` (logout path) is always
followed by re-applying the stamp, and every re-register of context re-applies it. (The
attribution branch proved the real SDK drops it otherwise; `client.release.realSdk.test.ts` is
the owning proof.)

**RS-3.** Source maps join on the same id: upload `--release-version <sha7>` for the build that
serves, so an exception's stack symbolicates under the same `release` the timing events carry.

**RS-4.** Null release is monitored, not assumed away: the slow-open report shows the
null-release share per window, and AC-MC-011 bounds it after a release ships.

## 8. Timing semantics

**TM-1 (one event).** Exactly one `route_first_data` per navigation, router-level. No page wires
its own timing; no event is emitted for a navigation that never mounted the router.

**TM-2 (settle rule).** The open settles when no query is in flight **and** (a fetch was observed
since navigation, or the idle ceiling passed) — so a lazy chunk or auth gate that has not started
its reads is not reported as ~0 ms.

**TM-3 (outcome buckets, disjoint and exhaustive).** Every open is exactly one of:
- `completed` — settled before the cap; `duration_ms` = settle time;
- `timed_out` — still unsettled at the 15 s cap; `duration_ms` = the cap; `pending_reads` names
  what was still going;
- `abandoned` — the user navigated away unsettled; `duration_ms` = elapsed.

`timed_out` and `abandoned` are **never averaged, percentile-ed or charted as successful loads**.
Reports and dashboards show the three buckets separately (runbook § Interpreting, binding).
This contract's default percentile base is completed timings only; the decision draft's weaker
reading — a percentile over all outcomes — is acceptable **only** where the `timed_out` and
`abandoned` ratios are shown beside it, never instead of them.

**TM-4 (labels).** `route_first_data` is query-settling time. Nothing may label it paint, usable
content or web vitals; a route whose queries settle but whose render lags is not "fast" in this
contract. Route query-settling time is never reported as usable-content time (#3295 comment).

**TM-5 (temperature).** `cold` = first navigation of a page load, `warm` = every later
navigation. Cold ≠ empty cache; reports never claim cache effects from `temperature` alone.

**TM-6 (context).** Each open carries its ambient cohort: `tab_hidden` (visibility state at
send), `network` (browser effective type, fixed vocabulary `slow-2g|2g|3g|4g`, absent when the
browser gives none), `since_boot_ms` (app boot → first data), plus the read summary (§6).
Offline/paused reads are `pending`, attributed at the cap — a parked offline fetch is exactly the
"nothing settles" case this contract must catch, not a success.

**TM-7 (foreground/background).** A hidden-tab open is still counted (it is a real wait) but is
always separable via `tab_hidden`; comparisons below never mix hidden and visible cohorts.

## 9. Cohorts, percentiles, low volume, comparisons

**CP-0 (measure register).** The contract covers four measure families; each names its event,
denominator and cohorts (the decision draft's table, adopted verbatim as the register):

| Family | Event(s) | Denominator | Cohorts | Statistic |
|---|---|---|---|---|
| Page-open speed | `route_first_data` | every navigation that emitted the event, **including** `timed_out` and `abandoned` | `route` × `temperature` × `release` | p50/p90/p95 (p99 where N ≥ 100); timeout and abandonment as separate ratios |
| Core web vitals | `$web_vitals` | every LCP/INP/CLS sample | route × release | p75 (Google's threshold basis). ⚑ The SDK's own route property is **assumed** usable — inspect live before any per-route vitals tile |
| Sign-in works | `auth_login_succeeded` / `auth_login_failed` | all login attempts | `method`, `reason_code` | ratio (low-volume rule CP-4) |
| Critical journey / freshness / capacity | probe `probe_run` (#3306) · `erp_push_outcome` · `job_run` · capacity relay (#3304) | probe runs; outbox transitions; expected runs = window ÷ cadence; scrape interval | probe location; `domain`; job; service/label | ratios and counts; a missing run or scrape is the signal (`skipped` never counts as failure) |

**CP-1 (axes).** Every comparison names all of: `release`, `route`, `temperature`,
`tab_hidden`, `network`, and sample counts. A claim that omits an axis is not a finding.

**CP-2 (percentiles).** p50 / p90 / p95 are computed over **completed timings only**, per route
and cohort, with p99 only where the cohort carries N ≥ 100. Reports state N alongside every
percentile. (The attribution worker's report prints p90 today; dashboards may chart p95 — the
definition, not the tool, is the contract.)

**CP-3 (slow open).** "Over 10 s" = `duration_ms ≥ 10_000` in any outcome bucket (a `timed_out`
open is 15 s and therefore also over 10 s). The slow-open **rate** denominator is all opens of
the route in the window, never only completed ones.

**CP-4 (low volume).** Percentile claims need **N ≥ 30 completed opens** per cohort per route;
below that, reports show counts and rates only and suppress percentiles rather than implying a
ranking, and a release comparison pools by `module` with the pooling stated in the tile or
report. Routes under 10 opens/week are reported as low-volume, included in totals, excluded
from regression comparisons. Low-volume measures (sign-in at ≈15 successes/week, probe runs) are
**ratios with an explicit n**, and their alerts fire only on **sustained** failure (3 consecutive
windows), never on a single event. (N=30 chosen reversibly; §13.)

**CP-5 (change claims).** "Release X improved route Y" requires: same route pattern before/after,
release coverage of the window **≥ 90%** (RS-4 — today's live production share is ~46.5% missing,
which is exactly the defect this rule guards against), both cohorts N ≥ 30, and cohort axes held
fixed. Mixed or unattributed observations cannot establish improvement (runbook, binding).

**CP-6 (dashboards read the contract).** Any provisioned tile built on `route_first_data` must
filter or group so that a reader cannot mix buckets (a "median open" tile without the
completed-only filter is a defect against this section).

## 10. Event volume

**EV-1 (budget).** Navigation costs at most two app events: `app_route_viewed` +
`route_first_data`. No per-read events, no per-panel events (§4 MR-4), no heartbeat events.
Everything else in this contract rides properties on those two (or the SDK's own).

**EV-2 (estimate + check).** At current traffic this is thousands of events/month — far under the
1M/month free event allowance (verified: PostHog free tier, first 1M events free each month,
https://posthog.com/docs/billing/estimating-usage-costs). The daily quota workflow
(`posthog-quota.yml`, fail-closed) remains the standing guard; any contract change that adds an
event name must state its per-navigation cost in the PR.

**EV-3 (survey/error products excluded here).** `$exception` and survey events bill against
their own products/allowances, not the navigation budget; their sizing lives in
`posthog-operations.spec.md` / the flags-and-provisioning spec.

## 11. The availability-oracle slot (for the probe worker, #3306)

**AV-1.** The app's own signals cannot prove availability (a browser that cannot reach the app
cannot report it). Availability is an **external probe's** verdict. Per the 2026-12-01 owner
ruling (#3306, `docs/specs/ph-availability-probe.spec.md`), the runner is a **Cloudflare Worker**
(`workers/availability-probe/`, cron `*/15 * * * *` — **every 15 minutes**, per-request timeout
10 s; overriding the earlier 10-minute GitHub Actions draft). Each run emits four `probe_run`
events via the capture API (`/i/v0/e/`) with the project token — three per-check events
(`check`: `fe`/`api`/`journey`) plus one aggregate (`check`: `run`, `failed_checks`: 0–3) —
carrying `ok`, `duration_ms`, `status_code`, `release` (`api` only, from the deployed health
version string), `location` (`cloudflare-worker`, or `test-box`/`local` in acceptance runs),
`environment`, `run_id`, and `error_code`, with synthetic distinct id `probe:availability` and
`$process_person_profile: false` — never a URL with ids, never a credential, never page text.
The journey check is read-only (a synthetic, least-privilege identity; no writes of any kind; if
the owner refuses the identity, the fallback is unauthenticated fe/api checks and the runbook
says plainly that sign-in and data-read health are then unverified).

**AV-2 (staleness).** At the 15-minute Cloudflare Worker cadence the probe is **stale when fewer
than 1 aggregate `check = 'run'` event has arrived in the last 35 minutes** (2 missed cron
periods + 5-minute ingestion-lag margin, tolerating Cloudflare's documented missed invocations)
— the worker silently stopping is the single most dangerous failure (a dead probe otherwise reads
as "all healthy"). The repeated-failure condition evaluates the latest 3 aggregate `check = 'run'`
events and fires only when **3 consecutive runs fail** so a single blip never pages. Stale and
repeated-failure compose **one** alert slot (§12 slot 3). When PostHog itself is down, the probe
must not try to record that through PostHog — the Worker calls the independent Telegram
notification path directly (existing approved bot, ADR-0047).

**AV-3 (not a customer promise).** Probe results, ratios and staleness alarms are internal
measurement (#3301 boundary — see `posthog-flags-and-provisioning.spec.md` §8).

## 12. Alert allowance (free tier, verified)

Verified 2 Dec 2026 against https://posthog.com/docs/alerts: insight alerts exist for trends,
funnels (steps + trends views) and SQL insights; **a free-tier organisation can create up to 5
alerts total**; destinations are in-app + email + Slack/Discord/Teams/webhook; insight alerts
send no "resolved" payload (receivers auto-resolve); PostHog auto-disables alerts with invalid
configuration and emails subscribers, but never re-enables them.

**AL-1.** The Director decision's five alert slots map onto the five-alert cap exactly. All five
are **hourly** (the free plan's finest insight-alert cadence; every-15-minutes needs the paid
Boost tier — verified, pricing), and slots 1–4 are **composite** (one SQL/any-row insight each,
expressing "sustained" inside the query window) so the budget stretches:

| # | Alert | Source | Condition family |
|---|---|---|---|
| 1 | Background job missing **or** failed **or** org errors (one composite, any-row SQL) | `job_run` (#1532 S3) | missing run per cadence window; failed > 0; `org_error_count > 0` |
| 2 | Money push failed / held / quarantined (one composite) | `erp_push_outcome` (#1532 S4) | failed > 0; held > 0; quarantine (ERP outage) in the four money domains |
| 3 | Probe stale or repeatedly failed (one composite) | `probe_run` (§11) | stale (< 1 aggregate run / 35 min); 3 consecutive failed runs |
| 4 | Sustained capacity (one composite over the metrics table) | DB/capacity relay (#3304) | 30-min average breach of a whitelisted series, threshold set after 7 days of data |
| 5 | Slow page opens | `route_first_data` | opens over 10 s > 5 in the hour (attribution branch's printed recipe) |

**AL-2.** Provisioning must **count alerts before creating any** and refuse to exceed 5 on the
free tier; a sixth need is a decision to drop or replace an existing one, or an owner upgrade —
never a silent extra (Boost at $250/mo buys 15-minute checks; real-time needs Scale — both
G-E owner gates). Error-tracking issue/spike notifications are a separate product surface whose
plan limits are **unverified** (the live check on 1 Dec returned "feature not available"), so
they are provisionally counted outside the 5 and relied on for nothing until verified; log alerts
(if the Logs pipeline is adopted, #3305 T-3305-4) are likewise a separate surface with a
5-minute free check cadence — record both verifications in the runbook ledger.

**AL-3.** Every alert is fire-drilled once before it is trusted (an alert never proven to fire is
a silent false signal — runbook posture, applies to all five).

## 13. Reversible decisions (this spec, not the owner's)

- **N=30** minimum completed samples for percentile claims (CP-4); **10 opens/week** low-volume
  route cutoff; **≥ 90%** release-share for any before/after claim (CP-5).
- Probe staleness **< 1 aggregate run in 35 minutes** at the 15-minute Cloudflare Worker cadence
  (AV-2, #3306 owner ruling 2026-12-01), with repeated failure = 3 consecutive failed aggregate
  runs; revisit only with the cadence.
- Slow-open alert threshold **> 5 opens over 10 s per hour** (from the attribution branch's
  printed recipe; revisit after 7 days of live data, like every threshold here).
- `'/unknown'` share threshold **< 5%** of `app_route_viewed` over a trailing week (AC-MC-002);
  `unnamed` reads **< 10%** per route (AC-MC-003); missing-`release` share **< 5%** weekly
  (RS-4, AC-MC-011) — tightened later, never silently raised.
- The registry lives with the route map (route-map worker's file layout); this spec fixes its
  schema, not its filename.

## 14. Functional requirements (EARS)

**Registry and naming**
- **FR-MC-001** — When any served route is requested, the system shall publish its analytics
  names (`route`, `module`, plus `nav_group`/`page_type`/`section` where carried) from the
  registry, and the route pattern shall be one of the canonical shapes (§5).
- **FR-MC-002** — When a path matches no registry entry, the system shall publish
  `/unknown`/`unknown` and no raw path segment, id or query string.
- **FR-MC-003** — When a record opens in the side panel, the system shall publish the underlying
  route once with `panel_context: 'panel'`, and never a second route identity.
- **FR-MC-004** — Where a list state carries scope, view or layout, when the list block captures
  an event about that state, the event shall carry the fixed-vocabulary dimension tokens (§3),
  and never a saved view's name or id.

**Query names**
- **FR-MC-005** — When a read is summarised into a first-open event, the system shall name it by
  the stable query-name contract (QN-1) and bound every published list (QN-3).

**Release**
- **FR-MC-006** — When analytics initialises, re-registers context, or is reset (logout), the
  system shall (re-)apply the `release` super property so every subsequent browser event carries
  the build id.
- **FR-MC-007** — When a deploy build runs, the system shall upload source maps under the same
  release id and serve no `.map` files (existing postbuild behaviour — restated as contract).

**Timing**
- **FR-MC-008** — When a navigation settles, times out at the 15 s cap, or is abandoned, the
  system shall emit exactly one `route_first_data` carrying exactly one outcome bucket (TM-3)
  with the ambient context (TM-6) and never more than one first-open event per navigation (TM-1).
- **FR-MC-009** — When a read is still fetching or paused (offline) at the cap, the system shall
  report it as `pending` in `pending_reads`, and never as a completed timing or an error class.
- **FR-MC-010** — Where a report or dashboard presents open timings, when it computes a duration
  statistic, it shall compute it over completed opens only and show sample counts (CP-2), keeping
  timeouts and abandonments as separate series.

**Volume, probe, alerts**
- **FR-MC-011** — When any contract consumer proposes a new event name, the provisioning gate
  shall reject it unless its per-navigation cost is declared and the daily quota check covers it.
- **FR-MC-012** — Where the availability probe emits on its 15-minute Cloudflare Worker cron
  (#3306), when fewer than 1 aggregate `probe_run` (`check = 'run'`) event has arrived in the
  last 35 minutes, the contract's staleness condition shall hold (AV-2), and repeated failure
  shall mean 3 consecutive failed aggregate runs; the probe family stays the only availability
  oracle, and a PostHog outage is reported via the Worker's independent Telegram path, never
  through PostHog itself.
- **FR-MC-013** — When alert provisioning would exceed the free-tier cap of 5 insight alerts,
  the system shall refuse with the count, names and the decision needed (AL-2).

## 15. Acceptance criteria

Layer per ADR-0010: **V** = Vitest unit, **G** = CI gate/script test, **E** = Playwright
(curated), **O** = owner/operator verification in PostHog (runbook step + recorded evidence).
The two running workers own the code under test for MC-AC-001/004/005/006/011; this slice proves
what is provable without crossing their seams and files the rest as acceptance for their briefs.

**Registry and routes**
- **AC-MC-001 [G]** Given `App.tsx`'s route config, when the registry gate runs, then every
  served route has a registry entry whose `route` matches the canonical shapes, whose `module`
  is a known token (never `unknown`), and which names a `nav_group` and `page_type`; deleting a
  registry line for a served route turns the gate red. *(FR-MC-001)*
- **AC-MC-002 [G/O]** Given a week of production events after the route-map worker ships, when
  the slow-open/report script or a HogQL check runs, then the `/unknown` share of
  `app_route_viewed` is below the §13 threshold, and the owner-accepted inventory (§5 list: HR,
  Materials, task, SPK, project sections, work orders) each resolves to its own name — evidenced
  by sample events per route. *(FR-MC-001, #3300 route acceptance)*
- **AC-MC-003 [O]** Given the same window, when read summaries are inspected, then no route's
  `unnamed` share exceeds the §13 bound; a route over the bound is a filed registry/key-naming
  defect, not accepted data. *(FR-MC-005, QN-2)*
- **AC-MC-004 [V]** Given a signed-in session that logs out, when the provider resets and
  re-registers context, then a subsequent capture still carries `release` (the attribution
  branch's real-SDK test is the owning proof; this contract accepts nothing weaker than the
  unmocked-SDK check). *(FR-MC-006)*
- **AC-MC-005 [V]** Given a panel open of a record, when the navigation is captured, then one
  `app_route_viewed` and one `route_first_data` exist for the underlying route and the event
  carries `panel_context: 'panel'`; given a full-page open of the same record, `panel_context`
  is `'page'`. *(FR-MC-003, MR-4 — new facade/registry dimension wiring; unit-owned here)*

**Timing**
- **AC-MC-006 [V]** Given one navigation, when the route settles, then exactly one
  `route_first_data` is captured even under a double effect mount (React StrictMode), a rapid
  second navigation, and a logout mid-open; its outcome bucket is exactly one of
  completed/timed_out/abandoned and the duration matches the bucket's rule. *(FR-MC-008, TM-1,
  TM-3 — the no-duplicate-first-open owner acceptance)*
- **AC-MC-007 [V]** Given an open where one read fails (RLS refusal) and one hangs past the cap,
  when the event is built, then `failed_reads` names the failed read with class `rls`, the
  hanging read is in `pending_reads`, `timed_out` is true, and no list exceeds its bound.
  *(FR-MC-005/009 — the attribution worker's suite is the owning proof; restated as acceptance)*
- **AC-MC-008 [E]** Given the curated first-open journey, when the app navigates through three
  routes, then the facade spy counts exactly three `route_first_data` and three
  `app_route_viewed`, each with a distinct route pattern and none `'/unknown'`. *(FR-MC-008,
  FR-MC-001 — one journey, spy on the facade, no network)*
- **AC-MC-009 [G]** Given the report/dashboard specs, when the tile gate runs, then any
  `route_first_data` duration statistic is computed over completed opens only and renders its
  sample count; a tile that mixes buckets fails the gate. *(FR-MC-010, CP-6)*

**Release, volume, alerts, probe**
- **AC-MC-010 [G]** Given the quota workflow, when it runs, then the events resource is checked
  fail-closed as today, and the contract's event inventory (`app_route_viewed`,
  `route_first_data`) has no third per-navigation event. *(FR-MC-011, EV-1)*
- **AC-MC-011 [O]** Given a week of production data after a release, when the null-release share
  is read, then it is under the accepted weekly bound (< 5%, target 0); the slow-opens report
  shows release coverage, and the over-10 s alert (slot 5) is provisioned within the five-alert
  cap and fire-drilled once. Evidence recorded privately; runbook row filled. *(FR-MC-006,
  AL-1/2/3)*
- **AC-MC-012 [O]** Given the availability probe on its 15-minute Cloudflare Worker cron (#3306),
  when a drill stops probe emission for 35+ minutes (0 aggregate `probe_run` events in the
  35-minute window), then the staleness condition fires on slot 3 and delivery is proven; a
  second drill (3 consecutive failed runs) proves the repeated-failure condition; a third drill
  (PostHog ingestion blocked) proves the independent Telegram path; restoring the probe resolves
  nothing automatically (insight alerts carry no resolved payload) and the drill records the
  receiver's auto-resolve behaviour. *(FR-MC-012, AL-3 — drill owned by the probe slice +
  operator)*

## 16. Bounded builds (seams named)

| Task | Size | Touches | Seam owner |
|---|---|---|---|
| T1 Route registry consolidation: one declarative table satisfying §4/§5 (merging the two branches' segment/record/section approaches), with the §5 inventory entries | M | `route.ts` + its test | **route-map worker** (`perf/1201-work-order-reads`) |
| T2 Registry gate: `App.tsx` routes ↔ registry table, canonical-shape check (AC-MC-001) | S | new `scripts/check-analytics-registry.mjs` + `npm run verify` wiring | this contract's builder (tiny, read-only over both files) |
| T3 `panel_context` dimension: facade/property + list/record shell wiring (AC-MC-005) | S | facade property, record shell/panel boundary | this contract, after the record-shell worker lands the panel seam (#3279) |
| T4 Read-naming sweep: any key head failing QN-1 renamed, with the report bound (AC-MC-003) | M | query keys across hooks | attribution worker + hook owners |
| T5 Slow-open dashboard + alert slot 5 from the attribution branch's printed spec | S | `scripts/posthog/spec/slowOpens.mjs`, provision script run | attribution worker spec, provisioning operator |
| T6 Report hardening: sample counts + completed-only statistics + low-volume pooling/suppression in `slow-opens.mjs` and provisioned tiles (AC-MC-009) | S | report script, dashboard spec | attribution worker |
| T7 Probe event contract + staleness alert slots 3 (AC-MC-012) | M | probe emitter | probe worker (#3306) |
| T8 Alert-allowance counter in provisioning (AC-MC-011) | S | `scripts/posthog/provision*.mjs` or the inventory script (§ flags-and-provisioning spec) | flags-and-provisioning builder |

Rules: new events go through the typed catalog and the tile/call-site gate; every dashboard tile
has a producer; each build updates `docs/analytics-events.md` (+ this spec's thresholds only via
a recorded decision). Docs-only changes push direct to `dev`.

## 17. Traceability

| Requirement | Source |
|---|---|
| FR-MC-001..004 | #3277 hierarchy + #3295 naming comment + #3300 route acceptance |
| FR-MC-005 | #3295 "which read made it slow" + attribution branch |
| FR-MC-006/007 | #3295 release coverage; ADR-0042; attribution branch reset fix |
| FR-MC-008..010 | #3295 timing comment; runbook § Interpreting; #3300 completed/timeout/abandoned separation |
| FR-MC-011/010/006 | #3300 event volume + release stamps |
| FR-MC-012 | #3300 Director decision (probe oracle); #3306 |
| FR-MC-013 | PostHog free-tier 5-alert cap (verified, https://posthog.com/docs/alerts) × Director decision's five slots |

## 18. Risks

- **Two branches touch `route.ts`** (attribution commit `c8e26c472` extended the segment sets;
  the route-map worker replaces it with a table). T1 must reconcile on one branch; until then
  neither merges a competing `route.ts` shape. This spec's canonical shapes are the referee.
- **The 5-alert cap is hard on the free tier.** Any new alert idea must displace an existing
  slot; "chart, don't alert" is the default for everything else.
- **Percentile claims from small samples** are the most likely misread (a p95 from 7 opens).
  CP-4's suppression is the guard; reviewers reject tile screenshots without sample counts.
- Alert cap for error-tracking notifications unverified (AL-2) — they are provisionally outside
  the 5 and relied on for nothing until PostHog confirms their plan limits; verify before any
  sixth alarm is proposed, including alongside log alerts.
