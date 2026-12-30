#!/usr/bin/env bash
# prove.sh: the fast checks before a push. CI is the full proof (owner, 10 Dec 2026: "I dont mind doing
# it only in CI"). Running CI's whole suite here first cost batch 2 about six hours for a 26-minute CI run.
#
#   scripts/prove.sh         guards, typecheck and both lints, a few minutes. Every step runs even after a
#                            red, and the end lists every red. All green stamps the commit, which the
#                            pre-push hook needs (scripts/ci-round.sh). Other script changes also run the
#                            CI script proofs. The full unit suite runs in CI's 8 shards (about 10 min);
#                            on the box as one process it took over 80 min (#3252).
#   scripts/prove.sh --box   affected browser journeys and, for migrations, schema freshness checks on
#                            the test box. After merge set PROVE_BASE to the pre-merge dev SHA.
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
  # ponytail: no full unit lane on the box; one process with coverage took 80+ min (#3252), CI shards it in ~10.
  local paths="$1" schema=0 path
  while IFS= read -r path; do
    case "$path" in
      supabase/migrations/*) schema=1 ;;
    esac
  done < <(printf '%s\n' "$paths")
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

# Scope only local proof. CI still runs the complete repository script suite.
agent_tooling_only() {
  local path found=0
  while IFS= read -r path; do
    case "$path" in
      CLAUDE.md|AGENTS.md|GEMINI.md|docs/*.md) ;;
      .claude/skill-overrides/*.md|.claude/skills-parked.txt|\
      scripts/brief.mjs|scripts/brief.test.mjs|scripts/check-design-guidance.mjs|\
      scripts/check-ux-evidence.mjs|scripts/check-ux-evidence.test.mjs|scripts/screen-gallery.mjs|\
      scripts/proof.mjs|scripts/proof.test.mjs|scripts/vendor-skills.sh|\
      scripts/sync-agent-surfaces.mjs|scripts/sync-agent-surfaces.test.mjs|\
      scripts/prove.sh|scripts/prove.test.mjs|pmo-portal/src/lib/__tests__/designGuidance.test.ts) found=1 ;;
      *) return 1 ;;
    esac
  done <<< "$1"
  [ "$found" = 1 ]
}

# The test lock enforces the app's Node major. Catch a mismatch before the script suite.
node_major="$(cat "$root/pmo-portal/.node-version")" || exit 1
if [ "$(node -p 'process.versions.node.split(".")[0]')" != "$node_major" ]; then
  echo "prove: use Node $node_major from pmo-portal/.node-version before running proof (found $(node -v))." >&2
  exit 1
fi

if [ "${1:-}" = "--self-test" ]; then
  agent_tooling_only $'CLAUDE.md\nscripts/brief.mjs\ndocs/ux/lessons.md\nscripts/vendor-skills.sh' || exit 1
  agent_tooling_only '.claude/skill-overrides/ask-matt/SKILL.md' || exit 1
  agent_tooling_only 'pmo-portal/src/lib/__tests__/designGuidance.test.ts' || exit 1
  for other in pmo-portal/src/lib/__tests__/other.test.ts pmo-portal/App.tsx supabase/migrations/x.sql scripts/new.mjs scripts/ci-round.sh \
    pmo-portal/package.json .github/workflows/ci.yml .githooks/pre-push .claude/hooks/gate.sh; do
    if agent_tooling_only $'scripts/brief.mjs\n'"$other"; then echo "FAIL: unexpected scope for $other"; exit 1; fi
  done
  if agent_tooling_only '' || agent_tooling_only 'docs/only.md'; then exit 1; fi
  echo "agent tooling scope: ok"
  run "a red step" false; run "a green step" true; run "another red step" false
  [ "$reds" = "  a red step"$'\n'"  another red step"$'\n' ] || { echo "FAIL: reds were '$reds'"; exit 1; }
  [ -z "$(box_needs 'pmo-portal/src/hooks/useThing.ts')" ] || { echo 'FAIL: shared code runs its full unit proof in CI, not on the box'; exit 1; }
  [ "$(box_needs 'supabase/migrations/0001_example.sql')" = schema ] || { echo 'FAIL: migrations need schema freshness proof'; exit 1; }
  needs_script_proofs 'scripts/example.mjs' || { echo 'FAIL: scripts need script proofs'; exit 1; }
  [ "$(box_needs $'supabase/migrations/x.sql\npmo-portal/src/lib/x.ts')" = schema ] || { echo 'FAIL: combined box lanes'; exit 1; }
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

if [ "$base" = origin/dev ] && [[ "$(git branch --show-current)" == batch/* ]] &&
   agent_tooling_only "$changes" && git diff --quiet --no-renames --diff-filter=DT "$base"...HEAD; then
  cd "$root" || exit 1
  run "agent tooling tests" node --test scripts/{brief,check-ux-evidence,proof,prove,sync-agent-surfaces,burst-hooks}.test.mjs
  run "screen gallery" node scripts/screen-gallery.mjs --self-test
  run "design guidance and fixture" "$root/scripts/with-test-lock.sh" bash -c 'cd pmo-portal && npx vitest run src/lib/__tests__/designGuidance.test.ts'
  run "agent mirrors" node scripts/sync-agent-surfaces.mjs --check
  run "skill installer syntax" bash -n scripts/vendor-skills.sh
  cd "$root/pmo-portal" || exit 1
else
  if needs_script_proofs "$changes"; then
    cd "$root" || exit 1
    run "script test list" node scripts/run-script-tests.mjs --self-test
    run "repository script tests" node scripts/run-script-tests.mjs
    run "CI support test AC-S21-005" node --test pmo-portal/e2e/support/AC-S21-005-*.test.mjs
    run "CI support test AC-1869" node --test pmo-portal/e2e/support/AC-1869-*.test.mjs
    run "CI slow journey test" node --test pmo-portal/e2e/support/slowJourney.test.mjs
    run "CI captured session test" node --test pmo-portal/e2e/support/capturedSession.test.mjs
    for script in ci-reds check-e2e-skips check-browser-shard-inventory check-e2e-time-budget check-slow-journey-files check-redirect-targets ci-test-scope ci-tree-proof shard-plan; do
      run "$script self-test" node "scripts/$script.mjs" --self-test
    done
    for script in check-e2e-isolation check-e2e-org-day check-nul-bytes ci-round ci-e2e e2e-local renumber-migration; do
      run "$script self-test" bash "scripts/$script.sh" --self-test
    done
    run "db-seed-prod test" bash scripts/db-seed-prod.test.sh
  fi
  cd "$root/pmo-portal" || exit 1
  run "repo guards" npm run --silent check:guards
  # The unit tests that scan the source tree: a change can break them far from its own tests (batch 2, 12 Dec; #3752).
  # They take about 20 s together; the full unit suite stays in CI's shards.
  run "source tree tests" "$root/scripts/with-test-lock.sh" bash -c 'files=$(grep -rlE "readdirSync|\bclosure\(" src pages test --include="*.test.ts" --include="*.test.tsx") && [ -n "$files" ] && npx vitest run $files'
  run "typecheck" "$root/scripts/with-test-lock.sh" npm run --silent typecheck
  run "lint" npm run --silent lint:ci
fi
run "lint scripts" npm run --silent lint:scripts
if [ -n "$reds" ]; then printf '\nprove: RED. Nothing is stamped. Fix every one of these, then run again:\n%s' "$reds" >&2; exit 1; fi
mkdir -p "$stamps"; echo "fast $(date -u +%FT%TZ)" > "$stamps/$(git rev-parse HEAD)"
if [ -n "$box_lanes" ]; then printf '\nprove: test box required for: %s\n' "$(echo "$box_lanes" | tr '\n' ' ')"; fi
echo; echo "prove: $(git rev-parse --short HEAD) stamped. Push it; CI is the full proof. Follow docs/ci-push-rules.md for post-merge box proof."
