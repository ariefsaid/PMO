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

## Read ceilings

`docs/perf/read-budget.json` records the measured first-screen and whole-screen data reads for
all 563 openable role-route pairs from the 29 November sweep. Targets are 8 first / 15 total.
The first phase ends when the route content first appears, with no loading indicator. A browser
mutation observer snapshots started reads at that instant, before background reads settle.
The total phase waits for 800 ms of data quiet and scrolls every main scroll container to the bottom.
Each pair declares `expectedOutcome`: content, or a denied/error screen required by its access rules.
The fixed rich-seed catalogue expects denial for the engineer purchase-order print pair;
that pair stops at its denied state and budgets reads started up to that point.
Initialization attempts every pair and reports all failing URLs before exiting; it never writes a partial baseline.
Fetch/XHR reads include PostgREST, RPC, functions and storage, excluding auth and preflight.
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


The current baseline comes from the batch D Part 2 tables (0fc3d4f89, merged to dev).
412 pairs have numeric ceilings. The remaining 151 retain null ceilings with
`status: "unsettled"` and issue #3220, as approved by the coordinator; this includes
11 access-denied pairs for which the source report supplies no counts. Missing
counts are never inferred from another role or the previous build. The ratchet
prints every tracked exception, and the browser check attaches an unsettled
annotation instead of claiming to measure it. Untracked null values still fail.
A successful `--write` remeasurement replaces a tracked null with numeric ceilings
and removes its exception. Changing a measured ceiling into an exception requires
a new written reason and an issue.


Owner ruling: only **total** reads enforce the budget and its ratchet. First-content
reads remain measured and reported against both the stored reference and target 8;
exceeding either prints `READ BUDGET WARNING` and annotates the browser result.
First-only overruns and first-only reference updates never fail the job. Numeric
total overruns, unexplained total-ceiling increases, and untracked exceptions fail.
The pending #3220 exceptions remain unchanged until the post-revert cloud refill.
