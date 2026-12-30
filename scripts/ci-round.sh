#!/usr/bin/env bash
# ci-round.sh — the gate for every branch push and every pull request to dev.
#   check <branch> <sha>   called by .githooks/pre-push; exit 1 refuses the push
#   pr-check               called by .claude/hooks/pr-proof-gate.sh before `gh pr create`; exit 1 refuses
#   --self-test
# A push needs a proof stamp for that exact commit, written only by scripts/prove.sh after every step
# passed. The older gate stamped a commit when the rules page was printed; the page was printed three
# times on one branch and each push still went out unproven (owner, 2026-12-07).
# The stamp means the fast checks passed. CI is the full proof (owner, 10 Dec 2026); the round limit keeps
# it to 2 or 3 rounds, with every red of a round fixed in one push (docs/burst.md).
set -euo pipefail
MAX_ROUNDS=3
root="$(git rev-parse --show-toplevel)"
stamps="$(git rev-parse --git-common-dir)/ci-proof"

# level_of <sha> → none | local | full
level_of() { [ -f "$stamps/$1" ] && cut -d' ' -f1 "$stamps/$1" || echo none; }

# decide <gated> <proof level> <rounds> <owner_ok> <other_open_branch> <has_pr> <sign-in file in a batch> <hotfix_ok> → "ok" or the refusal reason
# A hotfix (owner, 14 Dec 2026): a hotfix/ branch pushed with HOTFIX_OK="<their words>" needs no proof stamp and is
# not refused for another open pull request. CI on the pull request to main is its proof.
decide() {
  [ "$1" = 1 ] || { echo ok; return; }
  if [ -n "${8:-}" ]; then
    [ "$3" -lt "$MAX_ROUNDS" ] || [ -n "$4" ] || { echo "$3 CI rounds already on this branch (limit $MAX_ROUNDS): the next needs the owner's OK, CI_ROUND_OK=\"<their words>\""; return; }
    echo ok; return
  fi
  [ "$2" != none ] || { echo "this commit has no proof stamp: run scripts/prove.sh (the fast checks; it stamps the commit when all pass). A hotfix/ branch may instead push with the owner's words, HOTFIX_OK=\"<their words>\""; return; }
  # Sign-in and permission code ships alone, with a security review (CLAUDE.md). A scripted move once
  # rewrote src/auth/ files on a batch branch unnoticed (#3478).
  if [ -n "${7:-}" ] && [ -z "$4" ]; then
    echo "this batch branch changes sign-in or permission code ($7): that ships alone, as its own PR with a security review. Move it out, or push with the owner's OK, CI_ROUND_OK=\"<their words>\""; return
  fi
  # Batching (owner, 2026-12-06): one branch open to dev at a time. A branch that is not yet a pull
  # request may not be pushed while another one is open; its commits belong on that branch.
  if [ -n "${5:-}" ] && [ -z "$4" ]; then
    echo "a pull request to dev is already open from '$5': add these commits to that branch (docs/burst.md). A change that must ship alone needs the owner's OK, CI_ROUND_OK=\"<their words>\""; return
  fi
  if [ "$3" -ge "$MAX_ROUNDS" ] && [ -z "$4" ]; then
    echo "$3 CI rounds already on this branch (limit $MAX_ROUNDS): the next needs the owner's OK, CI_ROUND_OK=\"<their words>\""; return
  fi
  echo ok
}

# gated_for <branch> → 1 unless the branch is a protected one (those take PRs, or docs-only pushes)
# A `box/` branch exists only so the test box can fetch a worker's commits. It starts no CI (no pull
# request, and pr-check refuses one), so it needs no stamp and does not count as a second open branch.
gated_for() { case "$1" in dev|main|production|box/*) echo 0 ;; *) echo 1 ;; esac; }

case "${1:-}" in
  --self-test)
    t() { [ "$(decide "$1" "$2" "$3" "$4")" = ok ] && r=ok || r=no; [ "$r" = "$5" ] || { echo "FAIL decide $*"; exit 1; }; }
    t 0 none 9 "" ok; t 1 none 0 "" no; t 1 full 0 "" ok; t 1 local 0 "" ok; t 1 full 2 "" ok; t 1 full 3 "" no; t 1 full 3 "go ahead" ok; t 1 none 3 "go ahead" no
    b() { [ "$(decide 1 full 0 "$1" "$2")" = ok ] && r=ok || r=no; [ "$r" = "$3" ] || { echo "FAIL batch $*"; exit 1; }; }
    b "" "" ok; b "" batch/1206-chores no; b "ship it alone" batch/1206-chores ok; [ "$(decide 0 none 0 "" batch/x)" = ok ] || { echo "FAIL batch ungated"; exit 1; }
    p() { [ "$(decide 1 "$1" 0 "" "" "$2")" = ok ] && r=ok || r=no; [ "$r" = "$3" ] || { echo "FAIL proof level $*"; exit 1; }; }
    p fast 0 ok; p fast 1 ok; p none 1 no
    h() { [ "$(decide 1 none "$1" "$2" batch/open 0 "" "$3")" = ok ] && r=ok || r=no; [ "$r" = "$4" ] || { echo "FAIL hotfix $*"; exit 1; }; }
    h 0 "" "ship the hotfix" ok; h 0 "" "" no; h 3 "" "ship the hotfix" no; h 3 "go ahead" "ship the hotfix" ok
    a() { [ "$(decide 1 full 0 "$1" "" 0 "$2")" = ok ] && r=ok || r=no; [ "$r" = "$3" ] || { echo "FAIL sign-in $*"; exit 1; }; }
    a "" "" ok; a "" pmo-portal/src/auth/policy.ts no; a "ship it alone" pmo-portal/src/auth/policy.ts ok
    g() { [ "$(gated_for "$1")" = "$2" ] || { echo "FAIL gated_for $*"; exit 1; }; }
    g dev 0; g main 0; g production 0; g box/3417-race 0; g batch/1206-x 1; g fix/one-screen 1; g release/v1 1
    echo "ci-round self-test: ok" ;;
  ack)
    echo "ci-round: 'ack' is gone. A push needs a proof stamp: run scripts/prove.sh" >&2; exit 1 ;;
  pr-check)
    case "$(git rev-parse --abbrev-ref HEAD)" in box/*) echo "a box/ branch is for the test box only and takes no pull request: its commits join the batch branch (scripts/accept-work.sh)" >&2; exit 1 ;; esac
    level="$(level_of "$(git rev-parse HEAD)")"
    # A hotfix/ branch already pushed at this commit went through the push gate with the owner's HOTFIX_OK.
    branch="$(git rev-parse --abbrev-ref HEAD)"
    case "$branch" in hotfix/*) [ "$(git rev-parse -q --verify "origin/$branch" 2>/dev/null)" = "$(git rev-parse HEAD)" ] && exit 0 ;; esac
    [ "$level" != none ] || { echo "$(git rev-parse --short HEAD) has no stamp: run scripts/prove.sh (a hotfix/ branch: push it first with HOTFIX_OK=\"<the owner's words>\")" >&2; exit 1; } ;;
  check)
    branch="$2"; sha="$3"
    # Gated: every branch except the protected ones. A branch pushed before its pull request exists
    # used to reach its first CI round without the rules being shown.
    gated="$(gated_for "$branch")"; rounds=0
    if [ "$gated" = 1 ] && command -v gh >/dev/null 2>&1; then
      rounds="$(gh run list --branch "$branch" --workflow ci.yml --event pull_request --limit 50 --json databaseId -q length 2>/dev/null || echo 0)"
    fi
    # Another human-opened pull request to dev, when this branch has none of its own yet. Bot branches
    # (dependency bumps, the release pull request) are not batches. gh missing or failing: no refusal.
    other=""; has_pr=0
    if [ "$gated" = 1 ] && command -v gh >/dev/null 2>&1; then
      [ "$(gh pr list --head "$branch" --base dev --state open --json number -q length 2>/dev/null || echo 0)" = 0 ] || has_pr=1
    fi
    if [ "$gated" = 1 ] && command -v gh >/dev/null 2>&1; then
      other="$(gh pr list --base dev --state open --limit 100 --json headRefName,author \
        -q "if any(.[]; .headRefName == \"$branch\") then \"\" else ([.[] | select(.author.is_bot | not) | select(.headRefName | startswith(\"release-please\") | not) | .headRefName] | first // \"\") end" 2>/dev/null || echo "")"
    fi
    auth=""
    case "$branch" in batch/*) auth="$(git diff --name-only "origin/dev...$sha" -- pmo-portal/src/auth/ 2>/dev/null | head -1)" ;; esac
    hotfix=""
    case "$branch" in hotfix/*) hotfix="${HOTFIX_OK:-}" ;; esac
    verdict="$(decide "$gated" "$(level_of "$sha")" "$rounds" "${CI_ROUND_OK:-}" "$other" "$has_pr" "$auth" "$hotfix")"
    # After a red round, every red step needs a written cause, evidence and fix (owner, 30 Dec 2026). CI_ROUND_OK does not waive it.
    if [ "$verdict" = ok ] && [ "$gated" = 1 ] && [ -z "$hotfix" ] && [ "$rounds" -gt 0 ]; then
      reds="$(node "$root/scripts/ci-reds.mjs" check "$branch" 2>&1)" || verdict="$reds"
    fi
    [ "$gated" = 0 ] || echo "$(date -u +%FT%TZ) $branch $sha rounds=$rounds ok='${CI_ROUND_OK:-}' hotfix='${hotfix}' -> $(printf '%s' "$verdict" | head -1)" >> "${CI_ROUND_LOG:-$HOME/.ci-round.log}"
    [ "$verdict" = ok ] || { echo "pre-push refused ($branch): $verdict" >&2; exit 1; } ;;
  *) echo "usage: scripts/ci-round.sh check <branch> <sha> | pr-check | --self-test" >&2; exit 2 ;;
esac
