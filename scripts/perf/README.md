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

`node scripts/perf/serve-dist.mjs <dist> <port>` serves a production build over HTTP/2 with `public/_headers` applied.
Use the `https://127.0.0.1:<port>` address it prints as `PERF_URL` or the base URL. Add `--http1` for the old plain HTTP/1.1 server.

`node scripts/perf/app-file-cache.mjs <label> <base url> <runs> <out.json> <route>...` measures first, second,
second-with-HTTP-cache-evicted and no-signal opens on the slow-device profile and prints medians. Local stack only.

## First-content observations

The route sweep records four independent times: the first visible `[data-loading-feedback]` cue, useful content, a working Activity filter action, and settlement. Useful content on ordinary routes requires the existing visible main heading and a visible `[data-first-content="ready"]` marker. Unmarked routes retain the old `firstViewport` comparison, but a lone heading or an alert-only error does not count as useful content. Errors remain visible in their own count.

Activity has a stricter gate because its history is rendered in a drawer: the sweep requires a visible `[role="dialog"]` containing a visible `[data-testid="record-history"][data-first-content="ready"]`. A project heading behind a closed or opening drawer cannot satisfy that milestone. The sweep records a missing Activity marker as unverified. It times the Changes button becoming available, then after capturing the original settlement snapshot clicks the filter, verifies `aria-pressed` changes, and restores the prior filter. That post-settlement check cannot change the route's read count or settlement result.

Settlement keeps the existing `PERF_QUIET` window (800 ms by default) and 30-second cap. Capped runs keep the cap value with a cap flag. A versioned milestone schema causes old probe and run rows to be repeated, so a previous first-content pass cannot stand in for the new measurements. The raw observer retains `first` for comparison with earlier sweeps. Compare both builds with the same observer; retain crash/denial checks independently of content timing.

A probe or measure exception is appended to `errors.jsonl` in `PERF_OUTPUT`. The row holds the role, route, step, mode, run number and the first line of the message. Query strings, tokens, credentials and the call log are removed. `probe.jsonl` and `runs.jsonl` keep their schema, so a rerun attempts the failed pair again. An error row is never deleted.

`report` lists every listed role-route pair that was attempted, including a pair whose probe failed and an openable pair with no run. `--runs N` (default 3) is the run count a complete pair needs in each mode.

| Report part | What it shows |
|---|---|
| Runs of N | Recorded runs in each mode against the expected count. |
| Status | `complete`, `partial`, `not measured` or `probe failed`, plus the count of failed runs that no later pass replaced. |
| A median with `(k of n)` | Only k of n runs reached that milestone. A milestone that no run reached stays `n/a`. |
| Coverage | Counts with their denominators: excluded for no seed row, not probed, probe failed, denied, openable, complete, partial, not measured, useful content unverified. |
| Failures | The last safe error and the attempt count for each open failure. |
| Not covered | Each excluded route and each pair that was never probed. |

Test the report logic with `node --test scripts/perf/route-sweep-report.test.mjs`. It needs no stack and no browser.

Observer and drawer-action regression proof: `node --test scripts/perf/first-content.test.mjs scripts/perf/activity-interaction.test.mjs` (uses the app's installed Chromium).

## Read ceilings

`docs/perf/read-budget.json` records the measured first-screen and whole-screen data reads for
all 563 openable role-route pairs (the five Daily sales pairs, measured on 31 December 2026, come on top). Targets are 8 first / 15 total.
All pairs were measured again on 29 December 2026 (#3733). The guard compares with `scripts/perf/read-budget-baseline.json`,
and `docs/perf/read-budget.json` holds the same limits. A row there with a `reason` is above its 13 December limit, and the reason
says why. Nine pairs read more and kept their old limit, so the guard still names them:

| Pairs | Why the limit did not rise |
|---|---|
| Purchase record and its tabs, for an Engineer (5) | The record is refused, and the page asked for it three times. The shared query rule now keeps a final refusal for one list stale time, so one read is sent. A measured run should lower these five |
| Purchase record, for Finance (1) | Two runs gave 16 and 18 reads in total |
| Project documents, for Admin, Executive and Finance (3) | The health pill (#2133) held the first content back, because the first content waits for every element named loading and the pill waits for the first content. One second of quiet ended the wait, so reads that start after the first content were counted as first reads. The pill placeholder has another name now. A measured run should lower these three |

The ratchet reports a ceiling increase for the raised rows until this baseline is on the base branch. CI only reports it.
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

CI runs the rich-seed read-budget sweep in report-only mode. It prints every pair over
8 first or 15 total reads and every pair without a matching scrolled baseline. The imported
non-scrolling counts are retained for reference but are not marked `scrolled: true`.
Measurement failures and ratchet failures are reported without blocking CI. To enforce
regressions and missing baselines, set `PERF_BUDGET_BLOCKING=1` or pass `--blocking` to the
shell runner; a manual CI dispatch can set `read_budget_blocking`.

On an isolated test-box slot, run the following complete sweep. It resets and seeds that slot,
then restores its normal seed on exit; never run it on a shared local database:

```sh
PERF_OUTPUT=/tmp/pmo-scrolled-baseline scripts/with-db-lock.sh bash scripts/perf/check-read-budget.sh --capture
```

The command writes `/tmp/pmo-scrolled-baseline/full-baseline.json` only when every catalogue
pair completes; failures are listed in `failures.json`. Review and adopt the complete baseline
in a deliberate one-time refresh before making the guard blocking: some actual scrolled counts
may exceed the old non-scrolling ceilings, so the current ratchet correctly rejects simply
raising those ceilings. Do not replace the baseline with a partial sweep.

The runner uses a production build, the rich seeds and a separate fresh browser context per pair.
`--remeasure` lowers existing ceilings only, and `--initialize` refuses an existing baseline.
Runtime request names and resolved ids stay in private `PERF_OUTPUT`. A terminal app error
boundary is not accepted as route content; a card-level error is settled content.

## Shell navigation reads (#3044)

Run `scripts/with-db-lock.sh node scripts/perf/shell-navigation.mjs` against a local Vite server
(`PERF_URL`, default `http://127.0.0.1:4173`). It signs in as Admin and Project Manager and reports
shell-family request names on home, Projects, a project, Approvals and back to Projects, using
one browser context per role. `PERF_SETTLE_MS` defaults to 6000 per step. Organization reads are
counted conservatively even when a page itself requests that table. The output contains no row
values or request bodies; keep runtime evidence in the private round report.

## Limited server

`limited-server.sh` gives the local stack the memory and processors of a small hosted server. Use it before a release that changes reads, and to choose the values in `scripts/server-size.mjs`. It runs on the test box only.

Push the branch as `box/<name>`. Then run one command from your worktree:

```sh
TEST_BOX_ALONE=1 scripts/test-box.sh box/<name> run scripts/perf/limited-server.sh check free 100
```

The command resets the database of that slot, loads the two large seed files, the daily sales seed and the daily profit seed, sets the limits, sends the load of 100 people, prints the report and removes the limits. Use `free-low` for the free size on a bad day. Use `pro` for the paid size. Use `default` for the free size with Supabase's own settings.

| Size | Memory | Settings |
|---|---|---|
| `free` | 320 MB | The `free` line of `scripts/server-size.mjs` |
| `free-low` | 320 MB | The `free` line, with 1 processor and a slow disk |
| `pro` | 850 MB | The `pro` line |
| `default` | 320 MB | The `default` line, with a buffer of 224 MB |

The memory is for the database, the API and the sign-in service together. Each size except `free-low` has 2 processors and 3,000 disk operations each second.

The hosted free server reaches 3,000 disk operations only for short peaks. Its guaranteed speed is 250 operations and 5 MB each second. `free-low` has only this speed.

Read the first line of the report first. It counts the failed screens and the screens later than 3.5 seconds. The command ends with an error when they are more than 5% of all screens. One pause of about 4 seconds, when the server reads memory back from disk, is already 1% to 3% of a run of two minutes.

Known results on 27 December 2026 with 100 people. A very different number means an error in the limits or in the warm-up.

| Size | Failed screens | Later than 3.5 s | Screens | Result |
|---|---|---|---|---|
| `default` | 222 | 101 | 387 | Fails with 83.5% |
| `free` | 0 | 17 | 628 | Passes with 2.7%. Four other runs gave 0% to 2.1%. |

Four rules for a new measurement:

- Read the failed screens before the times. A read that fails at once looks like a fast page.
- Keep the warm-up run. When the memory is full for the first time, the server moves about 140 MB to disk at once and stands still for up to 25 seconds. The line "memory after the warm-up" must show memory on disk for the size `free`. If it shows 0, the pause can fall inside the measurement.
- Record pages (`load-capture.mjs --mix`) on a server without limits. A recording from a slow server holds the old delays.
- Hold the whole box (`TEST_BOX_ALONE=1`). Another run on the box changes the times.

What it does not model:

- Supabase shares processors between customers and gives no guaranteed amount. The copy has 2 for itself.
- The times are for the data. The drawing of the page in the browser is not in them. Use `route-sweep.mjs` for that.
- The people are a field organisation: most of them open one home screen. The table in `docs/runbooks/server-size.md` used four office roles on all pages, so its numbers are not comparable with this report.

To open real pages on the limited server, run `limited-server.sh free`, do the work, then run `limited-server.sh off`.

## Memory of a connection per read

`plan-memory.mjs` shows how much memory each read of the load mix takes on a database connection, and what one connection holds after all of them. Start the local stack, load the seeds as `load-mix.mjs` says, set `SUPABASE_ANON_KEY`, and run `node scripts/perf/plan-memory.mjs --json after.json`. It takes about 90 seconds. `--compare before=a.json after=b.json` prints one table of two runs. The results of 2 January 2027 are in `docs/perf-plan-memory-2027-01-02.md`.

## Project Overview request log (#3206)

`project-overview-reads.mjs` opens one project's Overview as the seeded project manager and records every data request.
It prints a table of the requests that repeat, with the count and the code that asks. Use a production build with source
maps, because the dev server mounts every effect twice. The commands and options are at the top of the script.
Local stack only. Keep the printed project identifiers to the seeded data.
