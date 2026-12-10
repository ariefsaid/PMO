#!/usr/bin/env bash
# prove.sh: the fast checks before a push. CI is the full proof (owner, 10 Dec 2026: "I dont mind doing
# it only in CI"). Running CI's whole suite here first cost batch 2 about six hours for a 26-minute CI run.
#
#   scripts/prove.sh         guards, typecheck and both lints, a few minutes. Every step runs even after a
#                            red, and the end lists every red. All green stamps the commit, which the
#                            pre-push hook needs (scripts/ci-round.sh). Unit tests: each worker runs its
#                            own, and CI runs the whole suite (on a 16-task batch "the tests the diff
#                            reaches" was the whole suite, 2 hours on one machine).
#   scripts/prove.sh --box   the browser journeys the diff reaches, on the test box. CI runs none on a pull
#                            request to dev. Start it with the CI round: a batch merges when both are green.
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

if [ "${1:-}" = "--self-test" ]; then
  run "a red step" false; run "a green step" true; run "another red step" false
  [ "$reds" = "  a red step"$'\n'"  another red step"$'\n' ] || { echo "FAIL: reds were '$reds'"; exit 1; }
  echo "prove self-test: ok"; exit 0
fi

[ -z "$(git status --porcelain)" ] || { echo "prove: commit or remove your changes first; a stamp is for one commit." >&2; exit 1; }

if [ "${1:-}" = "--box" ]; then
  # The box fetches the commit from GitHub. A box/ branch takes no pull request and starts no CI.
  branch="box/proof-$(git rev-parse --short HEAD)"
  journeys="$(node "$root/scripts/affected-e2e.mjs" --base "$base" 2>/dev/null | grep -E '^e2e/[^ ]+\.spec\.ts$' | tr '\n' ' ')"
  [ -n "$journeys" ] || { echo "prove: no browser journey reaches this diff."; exit 0; }
  git push -q --force origin "HEAD:refs/heads/$branch" || { echo "prove: could not push $branch for the test box." >&2; exit 1; }
  run "test box: affected browser journeys" "$root/scripts/test-box.sh" "$branch" e2e $journeys
  git push -q origin ":refs/heads/$branch" 2>/dev/null || true
  [ -z "$reds" ] || { echo; echo "prove: browser journeys RED. Fix them with the CI round's reds, in one push." >&2; exit 1; }
  echo; echo "prove: browser journeys green for $(git rev-parse --short HEAD)."; exit 0
fi

cd "$root/pmo-portal" || exit 1
run "repo guards" npm run --silent check:guards
run "typecheck" "$root/scripts/with-test-lock.sh" npm run --silent typecheck
run "lint" npm run --silent lint:ci
run "lint scripts" npm run --silent lint:scripts
if [ -n "$reds" ]; then printf '\nprove: RED. Nothing is stamped. Fix every one of these, then run again:\n%s' "$reds" >&2; exit 1; fi
mkdir -p "$stamps"; echo "fast $(date -u +%FT%TZ)" > "$stamps/$(git rev-parse HEAD)"
echo; echo "prove: $(git rev-parse --short HEAD) stamped. Push it; CI is the full proof. Screen changes: scripts/prove.sh --box at the same time."
