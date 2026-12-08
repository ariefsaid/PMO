# Where heavy test runs go, and the locks they take

Heavy run = whole unit suite, any pgTAP, any browser run, the repository script suite.
Light work (typecheck, lint, one or two test files) stays where you are.

## Pick the machine

| Run | Where |
|---|---|
| Whole unit suite, whole pgTAP job, browser journeys, script suite | **Test box** (below) |
| Touched pgTAP files, one browser journey, a quick diagnosis | Mac, under the locks below (max two heavy runs at once) |
| A run that measures time (a slow-CPU journey, a before and after comparison) | Test box, alone: `TEST_BOX_ALONE=1 scripts/test-box.sh ...` waits for every slot and holds them all |
| The merge gate | CI (`docs/ci-push-rules.md`) |

The test box is a dedicated Linux machine (8 cores, 24 GB) with the same tools as CI: Docker, Node 22,
Supabase CLI and Deno at CI's pins, Playwright Chromium, the Postgres 17 client, and a lean local Supabase stack.

## Use the test box

Push your branch first; the box fetches it from GitHub. Then from any worktree:

```
scripts/test-box.sh <branch> unit [vitest files...]   # whole suite if no files
scripts/test-box.sh <branch> db   [pgTAP files...]    # reset + test in one lock hold; all files if none
scripts/test-box.sh <branch> e2e  [playwright args]   # e2e-local.sh --reset, built app, 4 workers; your E2E_* vars pass through
scripts/test-box.sh <branch> run  <command...>        # anything else, from the repo root
```

e.g. the CI script suite: `scripts/test-box.sh <branch> run node scripts/run-script-tests.mjs`.

- **Slots.** The box (`contabo-test`, the only one) has four slots: own checkout, own Supabase stack, own DB lock. A run takes the
  first free slot (stderr prints `[test-box] slot N`), or waits until one frees. Never open your own
  checkout on a box to skip the queue, and never run `supabase` against another slot's stack.
- **Net lock (box-wide).** Any slot's Docker churn — stack start/stop, `db reset` — creates and
  destroys host veth interfaces, and Chromium aborts in-flight requests on every interface change
  (`net::ERR_NETWORK_CHANGED`): one slot's reset failed another slot's browser journeys mid-run
  (2 Dec, slot 4 — 77 asset loads, a lazy chunk import, two red journeys that pass
  elsewhere). The box runner exports `PMO_NET_LOCK=~/net.lock`: every container create/destroy
  step takes it EXCLUSIVE via `scripts/lib/net-lock.sh x` (db reset, supabase-start-lean.sh), and
  e2e-local.sh holds it SHARED for its whole Playwright phase. A reset may therefore wait minutes
  while another slot's e2e finishes — that serialization is the fix. Hand-running `supabase
  start`/`stop`/`db reset` on a box? Take the same exclusive hold:
  `scripts/lib/net-lock.sh x supabase db reset`.
- **A run is detached on the box.** Its log and exit code stay in `~/.tb/` there. A dropped
  connection or a sleeping Mac does not end it: the script reconnects and carries on. Stopping the
  script stops the run.
- **Use the script, not a copy.** A copied wrapper misses fixes; call the repo's `scripts/test-box.sh`
  (it pipes `scripts/test-box-remote.sh` to the box).
- **`scripts/prove.sh --box` runs the unit tests the diff reaches on the box** (`vitest --changed`), so a sleeping Mac cannot stop them. `PROVE_UNIT=local` keeps that step on the Mac.
- **The unit step also runs CI's changed-lines coverage gate** (80% of the changed lines), on the Mac or on the box. A diff with a migration also gets the assistant catalog check (`gen-assistant-catalog.mjs --check-db`) on a freshly reset local database.
- **No whole unit suite on a box:** 90+ minutes there vs about 8 on CI's split run. Pass the test files.
- **Gate on the printed result**, not the exit code of a pipe.
- **Ssh access** is the alias `contabo-test` (override with `PMO_TEST_BOX`). No access from your harness?
  Ask the owner.
- **Never** open ports, change the firewall, or put secrets or a `.env` with real keys on the box. The local
  stack's keys are the public demo keys. Need a system package? Ask the owner.
- Cancelled a run? The box ends it within about five minutes (dead-connection check) and frees its slot.

## Locks (Mac and box)

The local Supabase stack is **one shared database**. Concurrent `db reset` / `test db` / e2e corrupt each other.

- Wrap every DB-driving command in `scripts/with-db-lock.sh`.
- **Reset and test in one hold**: `scripts/with-db-lock.sh bash -c 'supabase db reset && supabase test db <files>'`.
  Separate holds let a sibling's reset land between them: false reds and false greens.
- Reset only when your branch changes a migration or the seed.
- Three locks, one core (`scripts/lib/flock-run.sh`): `with-db-lock.sh` (Supabase stack),
  `with-erpnext-lock.sh` (ERPNext dev bed), `with-test-lock.sh` (heavy vitest). Need several? Take them
  outermost first: **erpnext → db → test**. Each is re-entrant via its `*_LOCK_HELD` variable. A DB-lock
  holder takes at least two test slots (#2217).
- A full local unit suite, if ever: `npm run verify:locked`, never bare `npm run verify` (one full suite
  at a time; under contention unrelated tests time out).
- Each agent works in its **own worktree** off `dev`; worktrees isolate files, not the database.
- Stack wedged (`analytics`/`vector` blocking reset)? `scripts/supabase-start-lean.sh`.
  Migration-number collision? `scripts/renumber-migration.sh <old> <new>`.
