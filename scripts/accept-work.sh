#!/usr/bin/env bash
# accept-work.sh <branch> — bring a worker's branch into the batch you are on, only if its own proof
# holds here. Each ticket's last commit carries `Proof: <command>` (scripts/brief.mjs tells the worker
# so). This script merges without committing, runs every Proof command, and undoes the merge when one
# fails or when the branch has none. A worker's report is a claim; this is the check (7 Dec 2026: a
# report of 77 closed tickets was passed on unchecked, and four were wrong).
set -uo pipefail
branch="${1:?usage: scripts/accept-work.sh <branch>}"
cd "$(git rev-parse --show-toplevel)" || exit 1
[ -z "$(git status --porcelain)" ] || { echo "accept-work: commit or remove your changes first." >&2; exit 1; }
proofs="$(git log --format=%B "HEAD..$branch" | sed -n 's/^Proof: *//p')"
[ -n "$proofs" ] || { echo "accept-work: $branch has no 'Proof:' line in its commits. Send it back." >&2; exit 1; }
# A branch that changes what a person sees needs a UX evidence manifest (docs/ux/evidence-check.md). Leaving
# the `UX-Evidence:` line out is a refusal, not a way round the check. A branch with no such change is unchanged.
affected="$(git diff --name-only "HEAD...$branch" | node scripts/check-ux-evidence.mjs --affected)"
uxevidence="$(git log --format=%B "HEAD..$branch" | sed -n 's/^UX-Evidence: *//p')"
if [ -n "$affected" ] && [ -z "$uxevidence" ]; then
  echo "accept-work: $branch changes UI files but has no 'UX-Evidence: <evidence.json>' line in its commits:" >&2
  echo "$affected" >&2
  echo "Send it back to record evidence for each file (docs/ux/evidence-check.md)." >&2; exit 1
fi
# A branch that already rides an open pull request to dev is in a batch (7 Dec: two batches carried the
# same two branches, which cost one more merge and one more proof run).
me="$(git rev-parse --abbrev-ref HEAD)"
for head in $(gh pr list --base dev --state open --json headRefName,author --jq '.[] | select(.author.is_bot | not) | .headRefName' 2>/dev/null); do
  [ "$head" = "$me" ] && continue
  git fetch -q origin "$head" 2>/dev/null || continue
  if git merge-base --is-ancestor "$branch" FETCH_HEAD; then echo "accept-work: $branch is already in the open pull request branch $head. It reaches dev there." >&2; exit 1; fi
done
if ! git merge --no-ff --no-commit "$branch" >/dev/null 2>&1; then
  # The two baseline files are generated counts, so a conflict in them alone is settled by counting again.
  # The checks then fail if any count rose against dev. The colour check runs before its --write, because
  # --write records a higher count as readily as a lower one.
  other="$(git diff --name-only --diff-filter=U | grep -vxE 'scripts/(ui-library|colour-tokens)-baseline\.json' || true)"
  if [ -n "$other" ] || [ -z "$(git diff --name-only --diff-filter=U)" ]; then git merge --abort 2>/dev/null; echo "accept-work: $branch does not merge cleanly here. Send it back to be rebased." >&2; exit 1; fi
  git checkout --ours scripts/ui-library-baseline.json scripts/colour-tokens-baseline.json 2>/dev/null
  node scripts/check-colour-tokens.mjs && node scripts/check-colour-tokens.mjs --write >/dev/null \
    && node scripts/check-ui-library.mjs --update >/dev/null && node scripts/check-ui-library.mjs \
    || { git merge --abort; echo "accept-work: a count in a baseline file rose with $branch. Send it back." >&2; exit 1; }
  git add scripts/ui-library-baseline.json scripts/colour-tokens-baseline.json
  echo "accept-work: the baseline files conflicted and were counted again."
fi
while IFS= read -r proof; do
  echo "── accept-work: $proof"
  if ! bash -c "$proof"; then git merge --abort; echo "accept-work: RED: $proof. Nothing is merged. Send it back with this output." >&2; exit 1; fi
done <<< "$proofs"
# The check runs on the merged tree: it compares files with the tested revision, so this merge does not stale it.
while IFS= read -r ev; do
  [ -n "$ev" ] || continue
  echo "── accept-work: ux evidence $ev"
  if ! err="$(UX_CHANGED="$affected" node scripts/check-ux-evidence.mjs "$ev" 2>&1 >/dev/null)"; then echo "$err" >&2; git merge --abort; echo "accept-work: RED: UX evidence $ev. Nothing is merged. Send it back with the reasons above." >&2; exit 1; fi
done <<< "$uxevidence"
git commit -q --no-edit && echo "accept-work: $branch is in $(git rev-parse --abbrev-ref HEAD), $(echo "$proofs" | wc -l | tr -d ' ') proof(s) green."
