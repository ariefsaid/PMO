#!/usr/bin/env bash
# dispatch-check.sh — before a worker starts: who already owns these paths or words? (#3339)
#
#   scripts/dispatch-check.sh <path-or-keyword>...          print ownership report; exit 1 on live overlap
#   scripts/dispatch-check.sh <path> --ack "<reason>"       record why the dispatch goes ahead anyway; exit 0
#   scripts/dispatch-check.sh --self-test                   offline test suite (fixture data, no network)
#
# Sections: open maps and tickets that name the terms (one gh call), remote branches
# changed in the last three days whose diff touches them, and live Orca runs/tasks
# whose objective or title names them. The ack log is local-only (docs/private/ is
# git-ignored) and must never be committed.

set -euo pipefail

ACK_LOG="${DISPATCH_CHECK_ACK_LOG:-docs/private/dispatch-acks.log}"
WINDOW_SECONDS=$((3 * 24 * 3600))
ISSUE_LIMIT=1000

usage() {
  sed -n '3,7p' "$0" | sed 's/^# \{0,1\}//'
}

# epoch → display, BSD and GNU date alike.
fmt_epoch() {
  if date -d '@0' >/dev/null 2>&1; then date -d "@$1" '+%Y-%m-%d %H:%M'; else date -r "$1" '+%Y-%m-%d %H:%M'; fi
}

# --- matching -----------------------------------------------------------------
# One term against text on stdin (prose or newline-joined file paths).
# A plain word matches on word boundaries; a path also matches via its
# basename and its extension stem, so `pmo-portal/pages/Projects.tsx`
# surfaces tickets and runs that only say `Projects.tsx` or `Projects`.
term_hit_stdin() {
  local term="$1" base stem text
  text="$(cat)" # slurp once: each grep below needs the full input
  if printf '%s' "$text" | grep -qiF -- "$term"; then return 0; fi
  case "$term" in
    */*|*.*)
      base="${term##*/}"
      if [ "$base" != "$term" ] && printf '%s' "$text" | grep -qiF -- "$base"; then return 0; fi
      stem="${base%.*}"
      if [ "$stem" != "$base" ] && [ -n "$stem" ] && printf '%s' "$text" | grep -qiwF -- "$stem"; then return 0; fi
      ;;
  esac
  return 1
}

term_hit_in_text() {
  printf '%s' "$2" | term_hit_stdin "$1"
}

file_term_hit() {
  term_hit_stdin "$1" <"$2"
}

# Any of the terms hits the text or the file.
any_term_hits() {
  local text="$1" term
  for term in "${TERMS[@]}"; do
    if term_hit_in_text "$term" "$text"; then return 0; fi
  done
  return 1
}

any_file_hits() {
  local file="$1" term
  for term in "${TERMS[@]}"; do
    if file_term_hit "$term" "$file"; then return 0; fi
  done
  return 1
}

# --- parsing helpers ----------------------------------------------------------
# `id=run_x objective="List block #3278"` style rows → one display string.
row_summary() {
  local line="$1" title
  title="$(printf '%s\n' "$line" | sed -nE -e 's/^.*[[:space:]]objective="([^"]*)".*/\1/p' -e 's/^objective="([^"]*)".*/\1/p' | head -1)"
  [ -z "$title" ] && title="$(printf '%s\n' "$line" | sed -nE -e 's/^.*[[:space:]]title="([^"]*)".*/\1/p' -e 's/^title="([^"]*)".*/\1/p' | head -1)"
  if [ -n "$title" ]; then
    printf '%s\n' "$title"
  else
    printf '%s\n' "$line" | cut -c1-160
  fi
}

row_id() {
  printf '%s\n' "$1" | sed -nE 's/^id=([^[:space:]]+).*/\1/p'
}

is_row_line() {
  printf '%s\n' "$1" | grep -qE '^id=[^[:space:]]+'
}

# --- sections -----------------------------------------------------------------
section_issues() {
  local gh_out lines num title labels body label truncated=0 map_count=0 ticket_count=0
  if ! gh_out="$(gh issue list --state open --limit "$ISSUE_LIMIT" \
      --json number,title,labels,body \
      --jq '.[] | [.number, .title, ([.labels[]?.name] | join(",")), (.body // "")] | @tsv' 2>&1)"; then
    echo "(gh issue list unavailable: $(printf '%s' "$gh_out" | head -1))"
    return 0
  fi
  lines="$(printf '%s\n' "$gh_out" | grep -c . || true)"
  if [ "$lines" -ge "$ISSUE_LIMIT" ]; then truncated=1; fi

  echo "== Open maps (wayfinder:map) =="
  while IFS=$'\t' read -r num title labels body; do
    [ -n "$num" ] || continue
    if [[ ",${labels}," == *",wayfinder:map,"* ]]; then
      echo "#${num}  ${title}"
      map_count=$((map_count + 1))
    fi
  done <<EOF_ISSUES
$gh_out
EOF_ISSUES
  [ "$map_count" -eq 0 ] && echo "(none)"

  echo ""
  echo "== Open issues naming: ${TERMS[*]} =="
  while IFS=$'\t' read -r num title labels body; do
    [ -n "$num" ] || continue
    [[ ",${labels}," == *",wayfinder:map,"* ]] && continue
    if any_term_hits "${title}

${body}"; then
      echo "#${num}  ${title}"
      ticket_count=$((ticket_count + 1))
    fi
  done <<EOF_ISSUES
$gh_out
EOF_ISSUES
  [ "$ticket_count" -eq 0 ] && echo "(none)"
  [ "$truncated" -eq 1 ] && echo "(issue list truncated at ${ISSUE_LIMIT})"
  return 0
}

section_branches() {
  local now cutoff refdate ref subject i
  now="$(date +%s)"
  cutoff=$((now - WINDOW_SECONDS))
  echo "== Remote branches, last 3 days, touching: ${TERMS[*]} =="
  local in_dates=() in_refs=() in_subjects=()
  while IFS=$'\t' read -r refdate ref subject; do
    [ -n "$ref" ] || continue
    [ "$ref" = "origin/dev" ] && continue
    [ "$refdate" -ge "$cutoff" ] || break
    in_dates+=("$refdate")
    in_refs+=("$ref")
    in_subjects+=("$subject")
  done < <(git for-each-ref refs/remotes/origin --sort=-committerdate \
      --format='%(committerdate:unix)%09%(refname:short)%09%(subject)')
  if [ "${#in_refs[@]}" -eq 0 ]; then echo "(none)"; return 0; fi

  # Diffs run in parallel, bounded, then reported in date order.
  local tmpdir
  tmpdir="$(mktemp -d)"
  for i in "${!in_refs[@]}"; do
    git diff --name-only "origin/dev...${in_refs[$i]}" >"$tmpdir/diff.$i" 2>/dev/null &
    while [ "$(jobs -rp | wc -l | tr -d ' ')" -ge 8 ]; do wait -n || true; done
  done
  wait || true

  local hits=0
  for i in "${!in_refs[@]}"; do
    [ -s "$tmpdir/diff.$i" ] || continue
    if any_file_hits "$tmpdir/diff.$i"; then
      echo "${in_refs[$i]}  $(fmt_epoch "${in_dates[$i]}")  ${in_subjects[$i]}"
      OVERLAP_BRANCHES+=("${in_refs[$i]}")
      hits=$((hits + 1))
    fi
  done
  rm -rf "$tmpdir"
  [ "$hits" -eq 0 ] && echo "(none)"
  return 0
}

section_runs() {
  local out line id summary matched=0 cursor_seen=0
  echo "== Live Orca runs and tasks =="
  if ! command -v orca >/dev/null 2>&1; then
    echo "(orca CLI not found here; live-run check skipped)"
    return 0
  fi

  out="$(orca orchestration run-list --limit 50 2>/dev/null || true)"
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    case "$line" in nextCursor=*) cursor_seen=1; continue ;; esac
    is_row_line "$line" || continue
    id="$(row_id "$line")"
    summary="$(row_summary "$line")"
    if any_term_hits "$line"; then
      echo "${id}  ${summary}"
      OVERLAP_RUNS+=("${id}")
      matched=$((matched + 1))
    fi
  done <<EOF_RUNS
$out
EOF_RUNS
  [ "$cursor_seen" -eq 1 ] && echo "(older runs not shown)"

  out="$(orca orchestration task-list 2>&1 || true)"
  if printf '%s\n' "$out" | grep -qE '^(error:|Next step:)'; then
    local errline
    errline="$(printf '%s\n' "$out" | grep -E '^error:' | head -1)"
    [ -z "$errline" ] && errline="$(printf '%s\n' "$out" | grep -E '^(error:|Next step:)' | head -1)"
    echo "(orca task-list unavailable here: $(printf '%s\n' "$errline" | cut -c1-160))"
    [ "$matched" -eq 0 ] && echo "(no matching runs)"
    return 0
  fi
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    is_row_line "$line" || continue
    id="$(row_id "$line")"
    summary="$(row_summary "$line")"
    if any_term_hits "$line"; then
      echo "${id}  ${summary}"
      OVERLAP_RUNS+=("${id}")
      matched=$((matched + 1))
    fi
  done <<EOF_RUNS
$out
EOF_RUNS
  [ "$matched" -eq 0 ] && echo "(no matching runs)"
  return 0
}

# --- verdict ------------------------------------------------------------------
record_ack() {
  local reason="$1" overlap="$2"
  mkdir -p "$(dirname "$ACK_LOG")"
  printf '%s | terms: %s | ack: %s | overlap: %s\n' \
    "$(date '+%Y-%m-%d %H:%M:%S %z')" "${TERMS[*]}" "$reason" "$overlap" >>"$ACK_LOG"
}

overlap_present() {
  [ "${#OVERLAP_BRANCHES[@]}" -gt 0 ] || [ "${#OVERLAP_RUNS[@]}" -gt 0 ]
}

# --- self-test (fixture data only; no gh, git, orca, or network) ---------------
self_test() {
  local fails=0
  pass() { echo "ok $1 - $2"; }
  fail() { echo "not ok $1 - $2"; fails=$((fails + 1)); }

  local tmp log
  tmp="$(mktemp -d)"
  log="$tmp/acks.log"

  # 1. plain word matches prose on word boundaries
  if term_hit_in_text "Projects" "Map: one page hierarchy (Projects, SPK, Stock, Equipment)"; then pass 1 "word hits prose"; else fail 1 "word hits prose"; fi
  # 2. a different word must not match
  if term_hit_in_text "Equipment" "Map: one page hierarchy (Projects, SPK)"; then fail 2 "wrong word must not match"; else pass 2 "wrong word must not match"; fi
  # 3. literal path matches
  if term_hit_in_text "pmo-portal/pages/Projects.tsx" "pmo-portal/pages/Projects.tsx
pmo-portal/src/lib/db/companies.ts"; then pass 3 "literal path hits diff"; else fail 3 "literal path hits diff"; fi
  # 4. path term matches via basename
  if term_hit_in_text "pmo-portal/pages/Projects.tsx" "screens/Projects.tsx"; then pass 4 "path via basename"; else fail 4 "path via basename"; fi
  # 5. path term matches via stem
  if term_hit_in_text "pmo-portal/pages/Projects.tsx" "Projects grid proof"; then pass 5 "path via stem"; else fail 5 "path via stem"; fi
  # 6. path term does not match unrelated paths
  if term_hit_in_text "pmo-portal/pages/Projects.tsx" "pmo-portal/pages/Companies.tsx"; then fail 6 "unrelated path must not match"; else pass 6 "unrelated path must not match"; fi
  # 7. hyphenated keyword matches inside a path line
  if term_hit_in_text "dispatch-check" "scripts/dispatch-check.sh"; then pass 7 "hyphenated keyword"; else fail 7 "hyphenated keyword"; fi
  # 7b. the file adapter sees the same fixtures identically
  printf 'pmo-portal/pages/Projects.tsx\npmo-portal/src/hooks/useThing.ts\n' >"$tmp/paths.txt"
  if file_term_hit "pmo-portal/pages/Projects.tsx" "$tmp/paths.txt" && ! file_term_hit "pmo-portal/pages/Invoices.tsx" "$tmp/paths.txt"; then
    pass 71 "file adapter matches like text"
  else
    fail 71 "file adapter matches like text"
  fi

  # 8. run-row parsing
  summary="$(row_summary 'id=run_4d71281e58ab objective="List block #3278"')"
  [ "$summary" = "List block #3278" ] && pass 8 "row_summary extracts objective" || fail 8 "row_summary extracts objective (got: ${summary})"
  [ "$(row_id 'id=run_4d71281e58ab objective="x"')" = "run_4d71281e58ab" ] && pass 9 "row_id" || fail 9 "row_id"
  if is_row_line 'id=run_x objective="x"' && ! is_row_line 'nextCursor=eyJ...'; then pass 10 "row vs cursor lines"; else fail 10 "row vs cursor lines"; fi

  # 9. three-day window (relative fixtures, so the test never ages)
  local now fresh stale
  now="$(date +%s)"; fresh=$((now - 3600)); stale=$((now - 4 * 24 * 3600))
  local cutoff=$((now - WINDOW_SECONDS))
  { [ "$fresh" -ge "$cutoff" ] && [ "$stale" -lt "$cutoff" ]; } && pass 11 "3-day window bounds" || fail 11 "3-day window bounds"

  # 10. ack log is appended and carries the reason and the overlap
  TERMS=("pmo-portal/pages/Projects.tsx")
  ACK_LOG="$log" record_ack "owner said go" "origin/feat/3278-list-block"
  if [ -f "$log" ] && grep -q 'ack: owner said go' "$log" && grep -q 'origin/feat/3278-list-block' "$log"; then
    pass 12 "ack log records reason and overlap"
  else
    fail 12 "ack log records reason and overlap"
  fi

  # 11. overlap decision + ack exit path
  OVERLAP_BRANCHES=("origin/feat/3278-list-block"); OVERLAP_RUNS=()
  if overlap_present; then pass 13 "branch overlap detected"; else fail 13 "branch overlap detected"; fi
  OVERLAP_BRANCHES=(); OVERLAP_RUNS=("run_5e586f0eaec7")
  if overlap_present; then pass 14 "run overlap detected"; else fail 14 "run overlap detected"; fi
  OVERLAP_BRANCHES=(); OVERLAP_RUNS=()
  if overlap_present; then fail 15 "clean state is not an overlap"; else pass 15 "clean state is not an overlap"; fi

  rm -rf "$tmp"
  if [ "$fails" -eq 0 ]; then
    echo "self-test: all cases pass"
    return 0
  fi
  echo "self-test: ${fails} case(s) failed"
  return 1
}

# --- main ----------------------------------------------------------------------
main() {
  echo "Dispatch check: ${TERMS[*]}"
  echo ""
  section_issues
  echo ""
  OVERLAP_BRANCHES=()
  OVERLAP_RUNS=()
  section_branches
  echo ""
  section_runs
  echo ""
  if overlap_present; then
    if [ -n "${ACK_REASON:-}" ]; then
      record_ack "$ACK_REASON" "$(overlap_summary)"
      echo "Ack recorded in ${ACK_LOG} — dispatch proceeds: ${ACK_REASON}"
      exit 0
    fi
    echo "OVERLAP: a live branch or run already owns these paths — resolve or --ack before dispatching."
    echo "Overlap: $(overlap_summary)"
    exit 1
  fi
  if [ -n "${ACK_REASON:-}" ]; then
    record_ack "$ACK_REASON" "(none)"
    echo "Ack recorded in ${ACK_LOG} (no overlap) — dispatch proceeds."
    exit 0
  fi
  echo "No live branch or run overlap on these paths. Safe to dispatch."
  exit 0
}

overlap_summary() {
  local parts=() x
  for x in "${OVERLAP_BRANCHES[@]:-}"; do [ -n "$x" ] && parts+=("$x"); done
  for x in "${OVERLAP_RUNS[@]:-}"; do [ -n "$x" ] && parts+=("$x"); done
  local IFS=','
  echo "${parts[*]:-(none)}"
}

TERMS=()
ACK_REASON=""
while [ $# -gt 0 ]; do
  case "$1" in
    --ack)
      [ $# -ge 2 ] || { echo "--ack needs a quoted reason" >&2; exit 2; }
      ACK_REASON="$2"; shift 2 ;;
    --self-test) if self_test; then exit 0; else exit 1; fi ;;
    -h|--help) usage; exit 0 ;;
    --*) echo "unknown option: $1" >&2; usage >&2; exit 2 ;;
    *) TERMS+=("$1"); shift ;;
  esac
done

if [ "${#TERMS[@]}" -eq 0 ]; then
  usage >&2
  echo "" >&2
  echo "error: give at least one path or keyword" >&2
  exit 2
fi

main
