# Project navigation probe

Build from the repository root with `node scripts/perf/build-project-page.mjs`.
This uses Vite production build plus source maps and diagnostic lifecycle/query marks,
and restores the original source bytes in a finally block. Serve with Vite preview.
Run the navigation probe under `scripts/with-db-lock.sh` with `PERF_URL`,
`PERF_EMAIL`, `PERF_PASSWORD`, and `PERF_OUTPUT` supplied by the caller.
The output directory must be private and outside tracked files. Never publish traces:
they contain runtime request metadata. Use only the local Supabase stack.

`PERF_RUNS` defaults to five per mode. The throttled mode pins CPU to 4x and network
to Chrome DevTools Fast 4G (165ms CDP latency, 1,012,500 bytes/s down, 168,750 bytes/s up); the comparison disables both throttles.
Each navigation uses a fresh browser context, session storage captured after real login,
disabled HTTP cache, blocked service workers, and the same viewport/timezone.
The profile language is persisted as Indonesian for the run and restored afterward.
`PERF_STATEMENT_FIXTURE=1` installs the existing layout fixture only for statement
catalogue/totals, allowing comparison with that layout journey when local statement
snapshots are absent. Other application reads remain real. Record this flag in reports.

Run `node scripts/perf/summarize-project-page.mjs <private-output-directory>` while
source maps still match the recorded build. It writes per-task sampled attribution
and prints median milestones. DOM milestones are insertion/visibility observations,
not compositor paint times; the Paint Timing entries are reported separately.
A missing Periode is recorded as a failed observation, never a zero-time success.
Long-task sampling can attribute native work only to the available V8 frames; inspect
the retained Chrome timeline for causality before turning a correlation into a fix.

## Home reads probe (#3180)

`home-reads.mjs` opens the home (`PERF_PATH`, default `/`) as each role (`PERF_ROLES=admin,exec,finance,pm`) in fresh
browser contexts with a stored session and reports data reads on open, peak in flight and time to settled
(median and max of `PERF_RUNS`). `PERF_PHONE=1` uses a phone viewport, `PERF_SCROLL=1` scrolls to the bottom and adds
the read count after scrolling, `PERF_LIST=full` prints every read with its start offset and duration. Serve a
production build with `vite build --mode perf --outDir <dir>` then `vite preview --outDir <dir>` (a `perf` mode reads
`.env.local`, never the production env file). Run under `scripts/with-db-lock.sh`, local stack only.

The probe disables HTTP cache and reports encoded data-response bytes on open. `PERF_THROTTLE=1` applies 4x CPU
and Fast 4G (165 ms latency, 1,012,500 bytes/s down, 168,750 bytes/s up) to each measured context.

For concurrent users, capture the on-open calls with `load-capture.mjs <url> --out=<file> --only=dashboard-exec,...`
and replay them with `load-run.mjs --fixture <file> --users N`; keep the capture of the old build to compare.

## Installed-app open times (#3027)

`node scripts/perf/serve-dist.mjs <dist> <port>` serves a production build with `public/_headers` applied;
`node scripts/perf/app-file-cache.mjs <label> <base url> <runs> <out.json> <route>...` measures first, second,
second-with-HTTP-cache-evicted and no-signal opens on the slow-device profile and prints medians. Local stack only.

## First-content observations

The route sweep records firstViewport when a visible main heading and marked first content are ready, or, on unmarked pages, when no loading indicator intersects the opening viewport. A secondary panel can keep loading after marked first content is ready. The raw observer retains first (the original whole-main loading check), so deferred below-fold placeholders remain distinguishable from an unresolved opening screen. Compare both builds with the same observer; retain crash/denial checks independently of content timing.

Observer regression proof: `node --test scripts/perf/first-content.test.mjs` (uses the app's installed Chromium).

## Read ceilings

`docs/perf/read-budget.json` records the measured first-screen and whole-screen data reads for
all 563 openable role-route pairs from the 29 November sweep. Targets are 8 first / 15 total.
The first phase ends when route content first appears; another card may still be loading or show a settled error. A browser
mutation observer snapshots started reads at that instant, before background reads settle.
The total phase waits for 800 ms of data quiet and scrolls every rendered scroll container to the bottom, skipping elements under two pixels high.
The private measurement results record `walkSteps` per pair, including failed attempts.
Each pair declares `expectedOutcome`: content, or a denied/error screen required by its access rules.
The fixed rich-seed catalogue expects denial for the engineer purchase-order print pair;
that pair stops at its denied state and budgets reads started up to that point.
Initialization attempts every pair and reports all failing URLs before exiting; it never writes a partial baseline.
Fetch/XHR reads include PostgREST, RPC, functions and storage, excluding auth and preflight.
All matching reads are counted, including notification HEAD calls; no polling classifier is applied.
HTTP cache is disabled; each measurement gets a fresh browser context.

Under `scripts/with-db-lock.sh`, with a production preview and the rich performance seeds:
`PERF_URL=http://127.0.0.1:4277 node scripts/perf/read-budget.mjs --write` remeasures and
lowers ceilings only. `PERF_ROUTE` limits a lane's remeasurement to matching route labels.
A total-ceiling increase still fails and requires a new `reason` field alongside the edited ceiling.
The release job compares the file to its base commit and rejects unexplained total-ceiling raises or removed rows.
`--initialize` is only for a complete, previously unmeasured baseline and refuses an existing baseline.
Runtime request names and resolved record ids stay in private `PERF_OUTPUT` (default `/tmp/pmo-read-budget`).

The ordinary browser suite runs the top 20 static role-route pairs. The separate release
job uses `scripts/perf/check-read-budget.sh` and `e2e/read-budget.config.ts`, two workers,
and a 15-minute browser cap: every route once, in its worst measured role. That job owns its
rich seed, production build and preview; it resets to the normal seed on exit. The manual
`read_budget_full` workflow input runs all pairs; locally export `PERF_BUDGET_FULL=1` before
calling the same locked shell runner. The full sweep has a 30-minute browser cap.


The initial baseline used the batch D Part 2 tables; later remeasurements lower numeric
ceilings and fill tracked nulls using the corrected walk and readiness detector. The JSON
file decides the current measured/empty count. Unresolved rows keep null ceilings with
`status: "unsettled"` and an issue. Missing counts are never inferred from another role.
The ratchet prints every tracked exception, and browser checks attach an unsettled annotation
instead of claiming to measure it. Untracked null values still fail.
A successful `--write` remeasurement replaces a tracked null with numeric ceilings
and removes its exception. Changing a measured ceiling into an exception requires
a new written reason and an issue.


Owner ruling: only **total** reads enforce the budget and its ratchet. First-content
reads remain measured and reported against both the stored reference and target 8;
exceeding either prints `READ BUDGET WARNING` and annotates the browser result.
First-only overruns and first-only reference updates never fail the job. Numeric
total overruns, unexplained total-ceiling increases, and untracked exceptions fail.
The pending #3220 exceptions remain unchanged until the post-revert cloud refill.


`check-read-budget.sh --remeasure` owns a reset, rich seed, production preview and full
563-pair `--write` pass, then restores the normal seed. Use the DB lock outside the two-slot
test lock for this local measurement window. It preserves prior numeric ceilings when a new
count is higher, reports the overrun, and only writes actual reductions or newly measured rows.
A terminal app error boundary is not accepted as route content; a card-level error is settled
content. Routes without main use body, and saved-view denials recognise the rendered div title.

## Shell navigation reads (#3044)

Run `scripts/with-db-lock.sh node scripts/perf/shell-navigation.mjs` against a local Vite server
(`PERF_URL`, default `http://127.0.0.1:4173`). It signs in as Admin and Project Manager and reports
shell-family request names on home, Projects, a project, Approvals and back to Projects, using
one browser context per role. `PERF_SETTLE_MS` defaults to 6000 per step. Organization reads are
counted conservatively even when a page itself requests that table. The output contains no row
values or request bodies; keep runtime evidence in the private round report.
