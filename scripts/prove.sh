#!/usr/bin/env bash
# prove.sh: the fast checks before a push. CI is the full proof (owner, 10 Dec 2026: "I dont mind doing
# it only in CI"). Running CI's whole suite here first cost batch 2 about six hours for a 26-minute CI run.
#
#   scripts/prove.sh         guards, typecheck and both lints, a few minutes. Every step runs even after a
#                            red, and the end lists every red. All green stamps the commit, which the
#                            pre-push hook needs (scripts/ci-round.sh). Script changes also run the
#                            CI script proofs. Full unit tests go to the box: on a 16-task batch they
#                            took 2 hours on one machine.
#   scripts/prove.sh --box   affected browser journeys and, for shared code or migrations, full unit or
#                            schema freshness checks on the test box. Start it with the CI round.
#   scripts/prove.sh --self-test
set -uo pipefail
root="$(git rev-parse --show-toplevel)"
stamps="$(git rev-parse --git-common-dir)/ci-proof"
base="${PROVE_BASE:-origin/dev}"
reds=""
run() { # run <name> <command...>: keep going after a red, so one run lists every red
  local name="$1"; shift
  echo; echo "── prove: $name"
  "$@" || reds="$reds  $name"$'\n'
}

box_needs() { # newline-separated paths; output each required lane once
  local paths="$1" unit=0 schema=0 path
  while IFS= read -r path; do
    case "$path" in
      pmo-portal/src/components/*|pmo-portal/src/hooks/*|pmo-portal/src/lib/*|\
      pmo-portal/templates/*|pmo-portal/template/*|pmo-portal/blocks/*|pmo-portal/block/*|\
      pmo-portal/*/templates/*|pmo-portal/*/template/*|pmo-portal/*/blocks/*|pmo-portal/*/block/*|\
      pmo-portal/App.tsx|pmo-portal/test/setup*|pmo-portal/tsconfig*|pmo-portal/vite.config.*|pmo-portal/vitest.config.*|\
      tsconfig*|vite.config.*|vitest.config.*) unit=1 ;;
      supabase/migrations/*) schema=1 ;;
    esac
  done < <(printf '%s\n' "$paths")
  [ "$unit" = 0 ] || echo unit
  [ "$schema" = 0 ] || echo schema
  return 0
}

needs_script_proofs() {
  local path
  while IFS= read -r path; do
    case "$path" in scripts/*|package.json|pmo-portal/package.json) return 0 ;; esac
  done < <(printf '%s\n' "$1")
  return 1
}

if [ "${1:-}" = "--self-test" ]; then
  run "a red step" false; run "a green step" true; run "another red step" false
  [ "$reds" = "  a red step"$'\n'"  another red step"$'\n' ] || { echo "FAIL: reds were '$reds'"; exit 1; }
  [ "$(box_needs 'pmo-portal/src/hooks/useThing.ts')" = unit ] || { echo 'FAIL: shared code needs full unit proof'; exit 1; }
  [ "$(box_needs 'supabase/migrations/0001_example.sql')" = schema ] || { echo 'FAIL: migrations need schema freshness proof'; exit 1; }
  needs_script_proofs 'scripts/example.mjs' || { echo 'FAIL: scripts need script proofs'; exit 1; }
  for path in pmo-portal/src/components/Button.tsx pmo-portal/src/hooks/useX.ts pmo-portal/src/lib/x.ts pmo-portal/pages/example/blocks/X.tsx pmo-portal/src/components/templates/X.tsx pmo-portal/App.tsx pmo-portal/test/setup.ts pmo-portal/tsconfig.node.json pmo-portal/vite.config.ts pmo-portal/vitest.config.ts; do
    [ "$(box_needs "$path")" = unit ] || { echo "FAIL: $path needs full unit proof"; exit 1; }
  done
  [ "$(box_needs $'supabase/migrations/x.sql\npmo-portal/src/lib/x.ts')" = $'unit\nschema' ] || { echo 'FAIL: combined box lanes'; exit 1; }
  [ -z "$(box_needs 'docs/example.md')" ] || { echo 'FAIL: unrelated path needs no box lane'; exit 1; }
  needs_script_proofs 'pmo-portal/package.json' || { echo 'FAIL: package scripts need script proofs'; exit 1; }
  if needs_script_proofs 'docs/example.md'; then echo 'FAIL: unrelated path needs no script proofs'; exit 1; fi
  echo "prove self-test: ok"; exit 0
fi

[ -z "$(git status --porcelain)" ] || { echo "prove: commit or remove your changes first; a stamp is for one commit." >&2; exit 1; }
changes="$(git diff --name-only --no-renames "$base"...HEAD)" || { echo "prove: cannot compare against $base" >&2; exit 1; }
base_commit="$(git merge-base "$base" HEAD)" || { echo "prove: cannot find merge base for $base" >&2; exit 1; }
box_lanes="$(box_needs "$changes")"

if [ "${1:-}" = "--box" ]; then
  # The box fetches the commit from GitHub. A box/ branch takes no pull request and starts no CI.
  branch="box/proof-$(git rev-parse --short HEAD)"
  journeys="$(node "$root/scripts/affected-e2e.mjs" --base "$base" 2>/dev/null | grep -E '^e2e/[^ ]+\.spec\.ts$' | tr '\n' ' ')"
  [ -n "$journeys$box_lanes" ] || { echo "prove: no test box checks reach this diff."; exit 0; }
  git push -q --force origin "HEAD:refs/heads/$branch" || { echo "prove: could not push $branch for the test box." >&2; exit 1; }
  if [ -n "$journeys" ]; then run "test box: affected browser journeys" "$root/scripts/test-box.sh" "$branch" e2e $journeys; fi
  if [[ "$box_lanes" == *unit* ]]; then
    # CI's full PR lane, as one shard, then its report merge and changed-lines coverage gate.
    run "test box: full unit and coverage" "$root/scripts/test-box.sh" "$branch" run bash -c '
      cd pmo-portal || exit 1
      rm -rf .vitest-reports coverage
      npx vitest run --coverage --shard=1/1 --reporter=default --reporter=blob --reporter=json --outputFile.json=/tmp/unit-durations.json || exit $?
      npx vitest run --merge-reports --coverage || exit $?
      cd .. || exit 1
      node scripts/changed-lines-coverage.mjs --base "$1" --coverage pmo-portal/coverage/coverage-final.json --min 80
    ' _ "$base_commit"
  fi
  if [[ "$box_lanes" == *schema* ]]; then
    # Both checks compare against the live migrated schema; reset and compare under one DB lock.
    run "test box: schema freshness" "$root/scripts/test-box.sh" "$branch" run scripts/with-db-lock.sh bash -c '
      scripts/lib/net-lock.sh x supabase db reset --yes || exit $?
      export SUPABASE_DB_CONTAINER="${PMO_E2E_DB_CONTAINER:-supabase_db_pmo-portal}"
      port=${PMO_E2E_SUPABASE_PORT:-54321}
      export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$((port + 1))/postgres"
      fail=0
      node scripts/gen-assistant-catalog.mjs --check-db || fail=1
      node scripts/check-isolation-denominator.mjs || fail=1
      exit "$fail"
    '
  fi
  git push -q origin ":refs/heads/$branch" 2>/dev/null || true
  [ -z "$reds" ] || { printf '\nprove: test box RED:\n%s' "$reds" >&2; exit 1; }
  echo; echo "prove: test box checks green for $(git rev-parse --short HEAD)."; exit 0
fi

if needs_script_proofs "$changes"; then
  cd "$root" || exit 1
  run "script test list" node scripts/run-script-tests.mjs --self-test
  run "repository script tests" node scripts/run-script-tests.mjs
  run "CI support test AC-S21-005" node --test pmo-portal/e2e/support/AC-S21-005-*.test.mjs
  run "CI support test AC-1869" node --test pmo-portal/e2e/support/AC-1869-*.test.mjs
  run "CI slow journey test" node --test pmo-portal/e2e/support/slowJourney.test.mjs
  for script in check-e2e-skips check-browser-shard-inventory check-e2e-time-budget check-slow-journey-files check-redirect-targets ci-test-scope ci-tree-proof shard-plan; do
    run "$script self-test" node "scripts/$script.mjs" --self-test
  done
  for script in check-e2e-isolation check-e2e-org-day check-nul-bytes ci-round ci-e2e e2e-local renumber-migration; do
    run "$script self-test" bash "scripts/$script.sh" --self-test
  done
  run "db-seed-prod test" bash scripts/db-seed-prod.test.sh
fi
cd "$root/pmo-portal" || exit 1
run "repo guards" npm run --silent check:guards
run "typecheck" "$root/scripts/with-test-lock.sh" npm run --silent typecheck
run "lint" npm run --silent lint:ci
run "lint scripts" npm run --silent lint:scripts
if [ -n "$reds" ]; then printf '\nprove: RED. Nothing is stamped. Fix every one of these, then run again:\n%s' "$reds" >&2; exit 1; fi
mkdir -p "$stamps"; echo "fast $(date -u +%FT%TZ)" > "$stamps/$(git rev-parse HEAD)"
if [ -n "$box_lanes" ]; then printf '\nprove: test box required for: %s\n' "$(echo "$box_lanes" | tr '\n' ' ')"; fi
echo; echo "prove: $(git rev-parse --short HEAD) stamped. Push it; CI is the full proof. Run scripts/prove.sh --box at the same time."
