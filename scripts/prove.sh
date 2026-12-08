#!/usr/bin/env bash
# prove.sh — run what CI will run, on this exact commit, and stamp it. The pre-push hook and the
# pull-request gate accept only this stamp (scripts/ci-round.sh), so a push cannot be used to find
# out what is broken (owner, 2026-12-07: three CI rounds on one branch, each red a step never run).
#
#   scripts/prove.sh         every step of CI's `checks` job, the unit tests the diff can reach, the
#                            touched pgTAP files. Stamps `full`, or `local` when the diff also needs
#                            the test box.
#   scripts/prove.sh --box   before the pull request, at the same time as the plain run: the test-box
#                            steps (whole pgTAP job for a migration or seed change, the affected
#                            browser journeys for a screen change). Stamps `full`.
#   scripts/prove.sh --plan  print the steps for this diff and run nothing.
#   --self-test
#
# A stamp is for one commit. A new commit needs a new run.
set -uo pipefail
root="$(git rev-parse --show-toplevel)"
stamps="$(git rev-parse --git-common-dir)/ci-proof"
base="${PROVE_BASE:-origin/dev}"

# box_needs <changed file list on stdin> → the test-box steps the diff needs, one per line: db, e2e
box_needs() {
  local files; files="$(cat)"
  printf '%s\n' "$files" | grep -qE '^supabase/(migrations/|seed\.sql)' && echo db
  printf '%s\n' "$files" | grep -E '^pmo-portal/(pages/|src/components/|src/auth/|App\.tsx|index\.css)' | grep -qvE '\.test\.[tj]sx?$' && echo e2e
  return 0
}

# local_steps <changed file list on stdin> → the local steps the diff needs, one per line
local_steps() {
  local files; files="$(cat)"
  echo guards; echo typecheck; echo lint; echo lint-scripts; echo unit-related; echo build
  printf '%s\n' "$files" | grep -qE '^(scripts/|\.githooks/|\.claude/hooks/)' && { echo lock-tests; echo script-tests; }
  printf '%s\n' "$files" | grep -qE '^supabase/tests/.*\.test\.sql$' && echo pgtap-touched
  return 0
}

if [ "${1:-}" = "--self-test" ]; then
  eq() { [ "$1" = "$2" ] || { echo "FAIL $3: got '$1' want '$2'"; exit 1; }; }
  eq "$(printf 'docs/a.md\n' | box_needs | tr '\n' ' ')" "" "docs need no box"
  eq "$(printf 'supabase/migrations/1_x.sql\n' | box_needs | tr '\n' ' ')" "db " "migration needs db"
  eq "$(printf 'supabase/seed.sql\npmo-portal/pages/Companies.tsx\n' | box_needs | tr '\n' ' ')" "db e2e " "seed and screen"
  eq "$(printf 'pmo-portal/pages/Companies.test.tsx\n' | box_needs | tr '\n' ' ')" "" "a test file alone needs no journey"
  eq "$(printf 'supabase/tests/1_x.test.sql\n' | box_needs | tr '\n' ' ')" "" "a pgTAP file alone runs locally"
  eq "$(printf 'docs/a.md\n' | local_steps | tr '\n' ' ')" "guards typecheck lint lint-scripts unit-related build " "base steps"
  eq "$(printf 'scripts/x.sh\nsupabase/tests/1_x.test.sql\n' | local_steps | tr '\n' ' ')" "guards typecheck lint lint-scripts unit-related build lock-tests script-tests pgtap-touched " "script and pgTAP steps"
  echo "prove self-test: ok"; exit 0
fi

sha="$(git rev-parse HEAD)"
branch="$(git rev-parse --abbrev-ref HEAD)"
changed="$(git diff --name-only "$base"...HEAD)"
needs="$(printf '%s\n' "$changed" | box_needs)"
steps="$(printf '%s\n' "$changed" | local_steps)"

if [ "${1:-}" = "--plan" ]; then
  echo "commit $(git rev-parse --short HEAD) on $branch, against $base"
  echo "local steps: $(echo $steps)"; echo "test-box steps: $(echo ${needs:-none})"
  # the cost, before anyone starts a run: the last green time of each step on this machine
  if [ -f "$stamps/durations" ]; then echo "last green run of each step:"; awk '{ s=$1; $1=""; printf "  %3d min %s\n", s/60+1, $0; t+=s } END { printf "  %3d min in all\n", t/60+1 }' "$stamps/durations"
  else echo "no step has been timed on this machine yet"; fi
  exit 0
fi

[ -z "$(git status --porcelain)" ] || { echo "prove: commit or remove your changes first; a stamp is for one commit." >&2; exit 1; }

times="$stamps/durations"   # "<seconds> <step name>" per line, the last green run of each step on this machine
last_time() { [ -f "$times" ] && grep -F " $1" "$times" | tail -1 | cut -d' ' -f1; }
run() { # run <name> <command...>: stop at the first red step and name it
  local name="$1" t0; shift
  t0=$(date +%s)
  echo; echo "── prove: $name$(l=$(last_time "$name"); [ -n "$l" ] && echo "  (last run: $((l / 60 + 1)) min)")"
  if ! "$@"; then echo; echo "prove: RED at '$name'. Nothing is stamped. Find the cause, fix it, commit, run again." >&2; exit 1; fi
  mkdir -p "$stamps"; { [ -f "$times" ] && grep -vF " $name" "$times"; echo "$(( $(date +%s) - t0 )) $name"; } > "$times.new"; mv "$times.new" "$times"
}
stamp() { mkdir -p "$stamps"; echo "$1 $(date -u +%FT%TZ)" > "$stamps/$sha"; echo; echo "prove: $(git rev-parse --short HEAD) stamped $1."; }

if [ "${1:-}" = "--box" ]; then
  # The box fetches the commit from GitHub. A box/ branch takes no pull request and starts no CI, so
  # this step needs no local stamp first: run it at the same time as the local steps.
  [ -z "$(git status --porcelain)" ] || { echo "prove: commit or remove your changes first; a stamp is for one commit." >&2; exit 1; }
  branch="box/proof-$(git rev-parse --short HEAD)"
  git push -q --force origin "HEAD:refs/heads/$branch" || { echo "prove: could not push $branch for the test box." >&2; exit 1; }
  for need in $needs; do
    case "$need" in
      db)  # pgTAP reads only supabase/ and the definer list script. The same trees gave green before, so a
           # retry for a red browser step does not pay the 25-minute job again.
           dbtree="$(git rev-parse HEAD:supabase HEAD:scripts/anon-definer-inventory.mjs | tr '\n' ' ')"
           if [ "$(cat "$stamps/pgtap-green" 2>/dev/null)" = "$dbtree" ]; then echo "── prove: pgTAP skipped: supabase/ is unchanged since its last green run on the test box"
           else run "test box: whole pgTAP job" "$root/scripts/test-box.sh" "$branch" db; mkdir -p "$stamps"; echo "$dbtree" > "$stamps/pgtap-green"; fi ;;
      e2e) journeys="$(node "$root/scripts/affected-e2e.mjs" --base "$base" 2>/dev/null | grep -E '^e2e/[^ ]+\.spec\.ts$' | tr '\n' ' ')"
           if [ -n "$journeys" ]; then run "test box: affected browser journeys" "$root/scripts/test-box.sh" "$branch" e2e $journeys
           else echo "── prove: no browser journey reaches this diff"; fi ;;
    esac
  done
  git push -q origin ":refs/heads/$branch" 2>/dev/null || true
  mkdir -p "$stamps"; touch "$stamps/$sha.box"
  if [ -f "$stamps/$sha" ]; then stamp full; else echo; echo "prove: the test-box steps are green for $(git rev-parse --short HEAD). The local steps stamp it: scripts/prove.sh"; fi
  exit 0
fi

cd "$root/pmo-portal" || exit 1
for step in $steps; do
  case "$step" in
    guards)        run "repo guards" npm run --silent check:guards ;;
    typecheck)     run "typecheck" "$root/scripts/with-test-lock.sh" npm run --silent typecheck ;;
    lint)          run "lint" npm run --silent lint:ci ;;
    lint-scripts)  run "lint scripts" npm run --silent lint:scripts ;;
    unit-related)  run "unit tests the diff can reach" "$root/scripts/with-test-lock.sh" npx vitest run --changed "$base" --passWithNoTests ;;
    build)         run "build" npm run --silent build
                   run "entry preload list" npx vitest run src/lib/build/entryPreload.test.ts ;;
    lock-tests)    run "lock wrapper tests" python3 -m unittest discover -s "$root/scripts/tests" ;;
    script-tests)  # CI makes this Python environment before the suite; one test needs its packages
                   run "script test Python packages" sh -c 'python3 -I -m venv --clear /tmp/owner-material-loader-venv && /tmp/owner-material-loader-venv/bin/pip install -q -r "$1"' _ "$root/scripts/requirements-owner-material.txt"
                   run "script test suite" node "$root/scripts/run-script-tests.mjs" ;;
    pgtap-touched) files="$(printf '%s\n' "$changed" | grep -E '^supabase/tests/.*\.test\.sql$' | sed "s#^#$root/#" | tr '\n' ' ')"
                   run "touched pgTAP files" "$root/scripts/with-db-lock.sh" supabase test db $files ;;
  esac
done

if [ -n "$needs" ] && [ ! -f "$stamps/$sha.box" ]; then
  stamp local
  echo "This diff also needs the test box ($(echo $needs)): scripts/prove.sh --box. It can run at the same time as this one."
else
  stamp full
fi
