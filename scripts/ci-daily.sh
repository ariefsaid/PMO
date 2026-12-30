#!/usr/bin/env bash
# The daily full run of dev (#3252): unit, database, function, browser and serial tests on the newest dev.
# A merge to dev repeats only what its pull request did not cover, so this run is the backstop. A red here
# goes into the next batch. Without a run in 36 hours, the next merge runs everything (ci-tree-proof.mjs).
#
# It never dispatches on dev itself: the check names would land on dev's head commit, which main's
# protection reads. So it makes one commit without changes on top of dev, on a branch for today, and
# removes the branches of earlier days. The branch is never merged.
# Started daily by .github/workflows/dev-daily.yml, or by hand. usage: scripts/ci-daily.sh [--dry-run]
set -euo pipefail
cd "$(dirname "$0")/.."
api=repos/ariefsaid/PMO/git
branch="ci/dev-daily-$(date -u +%F)"
branches=$(gh api "$api/matching-refs/heads/ci/dev-daily-" --jq '.[].ref')
if grep -qx "refs/heads/$branch" <<<"$branches"; then echo "ci-daily: $branch exists, so today's run was already started"; exit 0; fi
dev=$(gh api "$api/ref/heads/dev" --jq .object.sha)
echo "ci-daily: full run of dev ${dev:0:10} on $branch"
[ "${1:-}" != --dry-run ] || exit 0
tree=$(gh api "$api/commits/$dev" --jq .tree.sha)
commit=$(gh api "$api/commits" -f "message=Daily full run of dev at ${dev:0:10}" -f "tree=$tree" -f "parents[]=$dev" --jq .sha)
gh api "$api/refs" -f "ref=refs/heads/$branch" -f "sha=$commit" --silent
scripts/ci-e2e.sh "$branch" --full || { gh api -X DELETE "$api/refs/heads/$branch" --silent; echo "ci-daily: the run did not start; $branch removed" >&2; exit 1; }
while read -r ref; do [ -z "$ref" ] || gh api -X DELETE "$api/$ref" --silent; done <<<"$branches"
