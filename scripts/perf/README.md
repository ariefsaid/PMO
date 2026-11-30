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

The route sweep records firstViewport when a visible main heading has no loading indicator intersecting the opening viewport. A lower section whose reads deliberately wait for scrolling does not block that mark. The raw observer retains first (the original whole-main loading check), so deferred below-fold placeholders remain distinguishable from an unresolved opening screen. Compare both builds with the same observer; retain crash/denial checks independently of content timing.

Observer regression proof: `node --test scripts/perf/first-content.test.mjs` (uses the app's installed Chromium).
