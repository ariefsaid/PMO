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
git merge --no-ff --no-commit "$branch" >/dev/null 2>&1 || { git merge --abort 2>/dev/null; echo "accept-work: $branch does not merge cleanly here. Send it back to be rebased." >&2; exit 1; }
while IFS= read -r proof; do
  echo "── accept-work: $proof"
  if ! bash -c "$proof"; then git merge --abort; echo "accept-work: RED: $proof. Nothing is merged. Send it back with this output." >&2; exit 1; fi
done <<< "$proofs"
git commit -q --no-edit && echo "accept-work: $branch is in $(git rev-parse --abbrev-ref HEAD), $(echo "$proofs" | wc -l | tr -d ' ') proof(s) green."
