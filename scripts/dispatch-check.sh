#!/usr/bin/env bash
# dispatch-check.sh — before a worker starts: who already owns these paths or words? (#3339)
#
#   scripts/dispatch-check.sh <path-or-keyword>...          print ownership report; exit 1 on live overlap
#   scripts/dispatch-check.sh <path> --ack "<reason>"       record why the dispatch goes ahead anyway; exit 0
#   scripts/dispatch-check.sh [--fresh] ...                 bypass the issue cache (default TTL 20 min)
#   scripts/dispatch-check.sh --self-test                   offline test suite (fixture data, no network)
#
# Output: the OVERLAP verdict with the overlapping branches (date + subject) and live
# runs one per line at the top, details below. Sections: open maps that name the terms
# or parent a matching ticket; open tickets naming the terms; remote branches of the
# last three days, not merged into origin/dev, whose changed files touch them (one
# diff per candidate branch, none for older or merged ones); live Orca runs — only
# workers with outcome=in_progress, only when the task title or its branch's changed
# files name a term. The issue list is one gh call, cached locally (docs/private/ is
# git-ignored). The ack log is local-only and must never be committed.

set -euo pipefail

ACK_LOG="${DISPATCH_CHECK_ACK_LOG:-docs/private/dispatch-acks.log}"
ISSUE_CACHE="${DISPATCH_CHECK_ISSUE_CACHE:-docs/private/dispatch-issues-cache.tsv}"
ISSUE_TTL="${DISPATCH_CHECK_ISSUE_TTL:-1200}"
WINDOW_SECONDS=$((3 * 24 * 3600))
ISSUE_LIMIT=1000
LIVE_WORKER_CAP=15

usage() {
  sed -n '3,9p' "$0" | sed 's/^# \{0,1\}//'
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

# --- small pure helpers (covered by --self-test) -------------------------------
# The one map rule: a map prints only when it names a term itself (matched=1)
# or its own number is among MATCHED_PARENTS (the parents of matched tickets);
# otherwise nothing prints for maps.
map_qualifies() { # $1 "1" when the map's own row matched a term, $2 the map's issue number
  local row_matched="$1" num="$2"
  if [ "$row_matched" = "1" ]; then return 0; fi
  [ -n "$num" ] && [ "$num" != "0" ] && [[ " ${MATCHED_PARENTS} " == *" ${num} "* ]]
}

ref_is_merged() { # $1 ref, $2 merged refs as one newline string (pure bash — no forks)
  [[ $'\n'"${2}"$'\n' == *$'\n'"${1}"$'\n'* ]]
}

worker_is_live() { # worker outcome field
  [ "$1" = "in_progress" ]
}

# --- issue list (one gh call, cached locally) ----------------------------------
ensure_issue_cache() { # prints the cache file path
  local now epoch header out
  if [ "$FRESH" != "1" ] && [ -f "$ISSUE_CACHE" ]; then
    header="$(head -1 "$ISSUE_CACHE" 2>/dev/null || true)"
    epoch="$(printf '%s' "$header" | sed -nE 's/^#dispatch-check-issues ([0-9]+)$/\1/p')"
    now="$(date +%s)"
    if [ -n "$epoch" ] && [ $((now - epoch)) -lt "$ISSUE_TTL" ]; then
      printf '%s\n' "$ISSUE_CACHE"
      return 0
    fi
  fi
  echo "(refreshing the issue cache — one gh call, ~10s; --fresh skips the cache)" >&2
  if out="$(gh issue list --state open --limit "$ISSUE_LIMIT" \
      --json number,title,labels,body,parent \
      --jq '.[] | [.number, .title, ([.labels[]?.name] | join(",")), (.body // ""), (.parent.number // 0)] | @tsv' 2>&1)"; then
    mkdir -p "$(dirname "$ISSUE_CACHE")"
    { printf '#dispatch-check-issues %s\n' "$(date +%s)"; printf '%s\n' "$out"; } >"$ISSUE_CACHE"
    printf '%s\n' "$ISSUE_CACHE"
    return 0
  fi
  if [ -f "$ISSUE_CACHE" ]; then
    echo "(gh failed: $(printf '%s' "$out" | head -1); using the stale cache)" >&2
    printf '%s\n' "$ISSUE_CACHE"
    return 0
  fi
  echo "(gh issue list unavailable: $(printf '%s' "$out" | head -1))" >&2
  return 1
}

# Line numbers of cache rows whose title/body name the term: the one rule —
# literal hit, or for path terms also basename and extension-stem word hits.
term_rule_lines() { # $1 term, $2 cache file
  local term="$1" f="$2" base stem
  grep -inF -- "$term" "$f" | cut -d: -f1 || true
  case "$term" in
    */*|*.*)
      base="${term##*/}"
      if [ "$base" != "$term" ]; then grep -inF -- "$base" "$f" | cut -d: -f1 || true; fi
      stem="${base%.*}"
      if [ "$stem" != "$base" ] && [ -n "$stem" ]; then grep -inwF -- "$stem" "$f" | cut -d: -f1 || true; fi
      ;;
  esac
}

collect_issues() {
  MAP_LINES=()
  TICKET_LINES=()
  MATCHED_PARENTS=""
  local cache num title labels body parentnum ln
  if ! cache="$(ensure_issue_cache)"; then
    MAP_LINES+=("(issues unavailable)")
    TICKET_LINES+=("(issues unavailable)")
    return 0
  fi

  # Two line-number sets: TERM-matched rows (the naming test), and the rows to
  # READ (term matches plus every map row, so the parent rule can run on all maps).
  local term_nums read_nums term
  term_nums="$(mktemp)"
  read_nums="$(mktemp)"
  for term in "${TERMS[@]}"; do term_rule_lines "$term" "$cache"; done | sort -nu >"$term_nums"
  { cat "$term_nums"; grep -inF 'wayfinder:map' "$cache" | cut -d: -f1 || true; } | sort -nu >"$read_nums"

  local -A matched_line=()
  while IFS= read -r ln; do
    [ -n "$ln" ] && matched_line["$ln"]=1
  done <"$term_nums"

  # One awk pass copies just the rows to read, tagged with their line number.
  local rows
  rows="$(awk 'NR==FNR { want[$1]=1; next } (FNR in want) { print FNR "\t" $0 }' "$read_nums" "$cache")"

  # Pass 1: matched tickets and the parents they name.
  local ticket_count=0
  local map_lines_data=""
  while IFS=$'\t' read -r ln num title labels body parentnum; do
    [ -n "$num" ] || continue
    [[ "$num" == '#'* ]] && continue
    if [[ ",${labels}," == *",wayfinder:map,"* ]]; then
      map_lines_data+="${ln}"$'\t'"${num}"$'\t'"${title}"$'\n'
    elif [ -n "${matched_line[$ln]:-}" ]; then
      TICKET_LINES+=("#${num}  ${title}")
      ticket_count=$((ticket_count + 1))
      [ "$parentnum" != "0" ] && MATCHED_PARENTS="${MATCHED_PARENTS} ${parentnum}"
    fi
  done <<<"$rows"

  # Pass 2: the one map rule — a map prints only when it names a term or parents a match.
  local qualifies mnum mtitle mparent
  local sorted_maps
  sorted_maps="$(
    printf '%s' "$map_lines_data" | while IFS=$'\t' read -r ln mnum mtitle; do
      [ -n "$mnum" ] || continue
      qualifies=0
      [ -n "${matched_line[$ln]:-}" ] && qualifies=1
      if [ "$qualifies" -eq 0 ] && map_qualifies 0 "$mnum"; then qualifies=1; fi
      [ "$qualifies" -eq 1 ] && printf '%s\t%s\n' "$mnum" "$mtitle"
    done | sort -rn
  )"
  while IFS=$'\t' read -r mnum mtitle; do
    [ -n "$mnum" ] || continue
    MAP_LINES+=("#${mnum}  ${mtitle}")
  done <<<"$sorted_maps"

  rm -f "$term_nums" "$read_nums"
  [ "$ticket_count" -eq 0 ] && TICKET_LINES+=("(none)")
  [ "${#MAP_LINES[@]}" -eq 0 ] && MAP_LINES+=("(none)")
  return 0
}

collect_branches() {
  BRANCH_LINES=()
  OVERLAP_BRANCHES=()
  local now cutoff refdate ref subject
  now="$(date +%s)"
  cutoff=$((now - WINDOW_SECONDS))
  local in_dates=() in_refs=() in_subjects=()
  local merged
  merged="$(git for-each-ref --merged=origin/dev --format='%(refname:short)' refs/remotes/origin)"
  while IFS=$'\t' read -r refdate ref subject; do
    [ -n "$ref" ] || continue
    [ "$ref" = "origin/dev" ] && continue
    [ "$refdate" -ge "$cutoff" ] || break
    ref_is_merged "$ref" "$merged" && continue # already in dev: not live work
    in_dates+=("$refdate")
    in_refs+=("$ref")
    in_subjects+=("$subject")
  done < <(git for-each-ref refs/remotes/origin --sort=-committerdate \
      --format='%(committerdate:unix)%09%(refname:short)%09%(subject)')
  if [ "${#in_refs[@]}" -eq 0 ]; then BRANCH_LINES+=("(none)"); return 0; fi

  # All candidates' branch-side commits and their changed files in ONE git log
  # --stdin walk: `origin/dev...B` ranges are exactly each branch's own work.
  local tmpdir
  tmpdir="$(mktemp -d)"
  local -A cand_i=()
  local i
  for i in "${!in_refs[@]}"; do cand_i["${in_refs[$i]}"]="$i"; done
  sed "s#^#origin/dev...#" < <(printf '%s\n' "${in_refs[@]}") \
    | git log --stdin --right-only --no-merges --format=%H --name-only >"$tmpdir/logout" 2>/dev/null || true
  awk '
      function ishex(s) { return s ~ /^[0-9a-f]+$/ && length(s) == 40 }
      { sub(/\r$/, "") }
      ishex($0) { cur = $0; next }
      NF { print cur "\t" $0 }
    ' "$tmpdir/logout" >"$tmpdir/commits" || true

  local matched_shas
  matched_shas="$(
    for term in "${TERMS[@]}"; do
      grep -iF -- "$term" "$tmpdir/commits" | cut -f1 || true
      case "$term" in
        */*|*.*)
          local b="${term##*/}"
          local stem="${b%.*}"
          [ "$b" != "$term" ] && grep -iF -- "$b" "$tmpdir/commits" | cut -f1 || true
          if [ "$stem" != "$b" ] && [ -n "$stem" ]; then
            grep -iwF -- "$stem" "$tmpdir/commits" | cut -f1 || true
          fi
          ;;
      esac
    done | sort -u
  )"

  # Attribute the matching commits to candidates: which refs contain each sha.
  local sha ref inflight=0
  local -A hit_ref=()
  while IFS= read -r sha; do
    [ -n "$sha" ] || continue
    (
      git branch -r --contains "$sha" 2>/dev/null | grep -v ' -> ' || true
    ) >>"$tmpdir/contains" &
    inflight=$((inflight + 1))
    if [ "$inflight" -ge 12 ]; then wait -n || true; inflight=$((inflight - 1)); fi
  done <<EOF_SHAS
$matched_shas
EOF_SHAS
  wait || true

  # Mark containing refs, then report in committerdate order (candidates are
  # sorted newest-first), so the verdict is deterministic run to run.
  local hits=0 r i
  while IFS= read -r r; do
    r="${r#"${r%%[![:space:]]*}"}" # trim leading spaces from `branch -r` output
    [ -n "${cand_i[$r]:-}" ] && hit_ref["$r"]=1
  done <"$tmpdir/contains"
  for i in "${!in_refs[@]}"; do
    r="${in_refs[$i]}"
    [ -n "${hit_ref[$r]:-}" ] || continue
    local line="${in_refs[$i]}  $(fmt_epoch "${in_dates[$i]}")  ${in_subjects[$i]}"
    BRANCH_LINES+=("$line")
    OVERLAP_BRANCHES+=("${in_refs[$i]}")
    OVERLAP_BRANCH_LINES+=("$line")
    hits=$((hits + 1))
  done
  rm -rf "$tmpdir"
  [ "$hits" -eq 0 ] && BRANCH_LINES+=("(none)")
  return 0
}

# JSON with {"result": {"<something>": [ ...rows ] }} → TSV lines of the given keys.
json_rows() { # $@ = keys, JSON on stdin
  python3 - "$@" <<'PY'
import json, sys
keys = sys.argv[1:]
try:
    d = json.load(sys.stdin)
except Exception:
    sys.exit(0)
res = d.get('result', d) if isinstance(d, dict) else d
rows = None
if isinstance(res, dict):
    for v in res.values():
        if isinstance(v, list) and (not v or isinstance(v[0], dict)):
            rows = v
            break
for r in rows or []:
    vals = []
    for k in keys:
        v = r.get(k)
        s = '' if v is None else str(v)
        s = s.replace('\\', '\\\\').replace('\t', '\\t').replace('\n', '\\n').replace('\r', '')
        vals.append(s)
    print('\t'.join(vals))
PY
}

# Workers from worker-list --json --full → "runId\toutcome\ttaskId\tworktree-path".
worker_rows() {
  python3 <<'PY'
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    sys.exit(0)
res = d.get('result', d) if isinstance(d, dict) else d
rows = None
if isinstance(res, dict):
    for v in res.values():
        if isinstance(v, list) and (not v or isinstance(v[0], dict)):
            rows = v
            break
def clean(s):
    return str(s).replace('\\', '\\\\').replace('\t', '\\t').replace('\n', '\\n').replace('\r', '')
for r in rows or []:
    run = r.get('runId') or ''
    outcome = r.get('outcome') or (r.get('projection') or {}).get('outcome') or ''
    task = r.get('taskId') or ''
    ws = r.get('workspace') or (r.get('resource') or {}).get('worktreeId') \
        or ((r.get('projection') or {}).get('workspace') or {}).get('id') or ''
    path = ws.split('::', 1)[1] if '::' in ws else ws
    print('\t'.join([clean(run), clean(outcome), clean(task), clean(path)]))
PY
}

collect_runs() {
  RUN_LINES=()
  OVERLAP_RUNS=()
  OVERLAP_RUN_LINES=()
  if ! command -v orca >/dev/null 2>&1; then
    RUN_LINES+=("(orca CLI not found here; live-run check skipped)")
    return 0
  fi
  if ! command -v python3 >/dev/null 2>&1; then
    RUN_LINES+=("(python3 not found here; live-run check skipped)")
    return 0
  fi

  # Workers in progress across all runs; run-list fetched concurrently because
  # objectives for the live runs are almost always needed next.
  local tmpdir
  tmpdir="$(mktemp -d)"
  ( orca orchestration run-list --json --limit 50 2>/dev/null | json_rows id objective >"$tmpdir/runs" ) &
  local runlist_pid=$!
  orca orchestration worker-list --json --full --limit 40 2>/dev/null | worker_rows >"$tmpdir/workers" || true
  wait "$runlist_pid" 2>/dev/null || true
  local line run task path
  local -A live_of_run=()
  while IFS=$'\t' read -r run outcome task path; do
    [ -n "$run" ] || continue
    worker_is_live "$outcome" || continue
    path="${path%%::*}"
    live_of_run["$run"]="${live_of_run["$run"]:+${live_of_run["$run"]}|}${task}=${path}"
  done <"$tmpdir/workers"
  if [ "${#live_of_run[@]}" -eq 0 ]; then
    RUN_LINES+=("(no live workers in progress)")
    rm -rf "$tmpdir"
    return 0
  fi

  # Task titles for every live run, fetched in parallel.
  local rid inflight=0
  for rid in "${!live_of_run[@]}"; do
    ( orca orchestration task-list --run "$rid" --json 2>/dev/null | json_rows id title status >"$tmpdir/tasks.$rid" ) &
    inflight=$((inflight + 1))
    if [ "$inflight" -ge 8 ]; then wait -n || true; inflight=$((inflight - 1)); fi
  done
  wait || true

  # Per live worker: task title match, or its branch's changed files. Git work
  # for all workers runs in parallel first, matching happens after.
  local workers wline tid wpath wbranch count=0
  for rid in "${!live_of_run[@]}"; do
    IFS='|' read -ra workers <<<"${live_of_run[$rid]}"
    for wline in "${workers[@]}"; do
      tid="${wline%%=*}"
      wpath="${wline#*=}"
      (
        wbranch="$(git -C "$wpath" branch --show-current 2>/dev/null || true)"
        printf '%s\t%s\t%s\n' "$tid" "${wpath}" "${wbranch}" >"$tmpdir/wb.$tid"
        if [ -n "$wbranch" ]; then
          git -C "$wpath" diff --name-only --no-renames "origin/dev...${wbranch}" >"$tmpdir/wd.$tid" 2>/dev/null || :
        fi
      ) &
      inflight=$((inflight + 1))
      if [ "$inflight" -ge 8 ]; then wait -n || true; inflight=$((inflight - 1)); fi
    done
  done
  wait || true

  local objective objectives matched ttitle tdiff wfile
  objectives="$(cat "$tmpdir/runs" 2>/dev/null || true)"
  for rid in "${!live_of_run[@]}"; do
    objective="$(printf '%s\n' "$objectives" | while IFS=$'\t' read -r id obj; do
      [ "$id" = "$rid" ] && printf '%s' "$obj" && break
    done)"
    [ -n "$objective" ] || objective="(objective unavailable)"
    matched=0
    IFS='|' read -ra workers <<<"${live_of_run[$rid]}"
    for wline in "${workers[@]}"; do
      tid="${wline%%=*}"
      wfile="$tmpdir/wb.$tid"
      [ -f "$wfile" ] || continue
      wpath="$(cut -f2 "$wfile")"
      wbranch="$(cut -f3 "$wfile")"
      ttitle="$(printf '%s\n' "$tmpdir/tasks.$rid" 2>/dev/null | while IFS=$'\t' read -r id title status; do
        [ "$id" = "$tid" ] && printf '%s' "$title" && break
      done)"
      tdiff="$tmpdir/wd.$tid"
      if { [ -n "$ttitle" ] && any_term_hits "$ttitle"; } || { [ -f "$tdiff" ] && [ -s "$tdiff" ] && any_file_hits "$tdiff"; }; then
        if [ "$matched" -eq 0 ]; then
          RUN_LINES+=("${rid}  ${objective}")
          OVERLAP_RUN_LINES+=("${rid}  ${objective}")
        fi
        RUN_LINES+=("   task ${tid}  ${ttitle:-(title unavailable)}${wbranch:+  [branch ${wbranch}]}")
        OVERLAP_RUNS+=("${rid}")
        matched=1
      fi
    done
    if [ "$matched" -eq 0 ]; then
      RUN_LINES+=("${rid}  ${objective}")
      RUN_LINES+=("   (live workers, but no task title or branch change names the terms)")
    fi
  done
  [ "${#RUN_LINES[@]}" -eq 0 ] && RUN_LINES+=("(no live workers in progress)")
  rm -rf "$tmpdir"
  return 0
}

# --- verdict -------------------------------------------------------------------
record_ack() {
  local reason="$1" overlap="$2"
  mkdir -p "$(dirname "$ACK_LOG")"
  printf '%s | terms: %s | ack: %s | overlap: %s\n' \
    "$(date '+%Y-%m-%d %H:%M:%S %z')" "${TERMS[*]}" "$reason" "$overlap" >>"$ACK_LOG"
}

overlap_present() {
  [ "${#OVERLAP_BRANCHES[@]}" -gt 0 ] || [ "${#OVERLAP_RUNS[@]}" -gt 0 ]
}

overlap_summary() {
  local parts=() x
  for x in "${OVERLAP_BRANCHES[@]:-}"; do [ -n "$x" ] && parts+=("$x"); done
  for x in "${OVERLAP_RUNS[@]:-}"; do [ -n "$x" ] && parts+=("$x"); done
  local IFS=','
  echo "${parts[*]:-(none)}"
}

print_verdict() {
  if overlap_present; then
    echo "OVERLAP: a live branch or run already owns these paths — resolve or --ack \"<reason>\" before dispatching."
    local line
    for line in "${OVERLAP_BRANCH_LINES[@]:-}"; do
      if [ -n "$line" ]; then echo "  ${line}"; fi
    done
    for line in "${OVERLAP_RUN_LINES[@]:-}"; do
      if [ -n "$line" ]; then echo "  ${line}"; fi
    done
  else
    echo "OVERLAP: none — no live branch or run on these paths."
  fi
}

print_details() {
  local line
  echo "== Maps (open, naming the terms or parenting a match) =="
  for line in "${MAP_LINES[@]}"; do echo "$line"; done
  echo ""
  echo "== Open issues naming: ${TERMS[*]} =="
  for line in "${TICKET_LINES[@]}"; do echo "$line"; done
  echo ""
  echo "== Remote branches, last 3 days, unmerged into dev, touching: ${TERMS[*]} =="
  for line in "${BRANCH_LINES[@]}"; do echo "$line"; done
  echo ""
  echo "== Live Orca runs (worker in progress) naming the terms =="
  for line in "${RUN_LINES[@]}"; do echo "$line"; done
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

  # 8-10. map filter: only naming or parenting maps are printed
  TERMS=("Projects.tsx")
  MATCHED_PARENTS=" 3277 "
  if map_qualifies 1 0; then
    pass 8 "map naming a term qualifies"
  else
    fail 8 "map naming a term qualifies"
  fi
  if map_qualifies 0 3277; then
    pass 9 "map parenting a matched ticket qualifies"
  else
    fail 9 "map parenting a matched ticket qualifies"
  fi
  if map_qualifies 0 0; then
    fail 10 "quiet unparented map must not qualify"
  else
    pass 10 "quiet unparented map must not qualify"
  fi

  # 8b. the term rule finds literal and stem rows, not unrelated ones (fixture cache)
  printf '#dispatch-check-issues 0\n3278\tList block: one assembled list\twayfinder:ticket\tbody naming pmo-portal/pages/Projects.tsx here\t3277\n2410\tProjects list and project record\twayfinder:ticket\t\t0\n9999\tUnrelated register fix\tbug\tsupplier bill booking\t0\n' >"$tmp/cache.tsv"
  local found="$(term_rule_lines "pmo-portal/pages/Projects.tsx" "$tmp/cache.tsv")"
  if printf '%s' "$found" | grep -qx '2' && printf '%s' "$found" | grep -qx '3' && ! printf '%s' "$found" | grep -qx '4'; then
    pass 81 "term rule hits literal and stem rows only"
  else
    fail 81 "term rule hits literal and stem rows only"
  fi

  # 10b. worker liveness filter
  if worker_is_live "in_progress" && ! worker_is_live "succeeded" && ! worker_is_live "failed"; then
    pass 101 "only in_progress workers count as live"
  else
    fail 101 "only in_progress workers count as live"
  fi

  # 10c. merged branches are skipped from the candidate set
  local merged="origin/dev
origin/int/1202-hierarchy
origin/merge/1202-batch-dev"
  if ref_is_merged "origin/int/1202-hierarchy" "$merged" && ! ref_is_merged "origin/feat/3278-list-block" "$merged"; then
    pass 102 "merged refs skipped, unmerged kept"
  else
    fail 102 "merged refs skipped, unmerged kept"
  fi

  # 11. three-day window (relative fixtures, so the test never ages)
  local now fresh stale
  now="$(date +%s)"; fresh=$((now - 3600)); stale=$((now - 4 * 24 * 3600))
  local cutoff=$((now - WINDOW_SECONDS))
  { [ "$fresh" -ge "$cutoff" ] && [ "$stale" -lt "$cutoff" ]; } && pass 11 "3-day window bounds" || fail 11 "3-day window bounds"

  # 12. ack log is appended and carries the reason and the overlap
  TERMS=("pmo-portal/pages/Projects.tsx")
  ACK_LOG="$log" record_ack "owner said go" "origin/feat/3278-list-block"
  if [ -f "$log" ] && grep -q 'ack: owner said go' "$log" && grep -q 'origin/feat/3278-list-block' "$log"; then
    pass 12 "ack log records reason and overlap"
  else
    fail 12 "ack log records reason and overlap"
  fi

  # 13-15. overlap decision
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
  OVERLAP_BRANCH_LINES=()
  OVERLAP_RUN_LINES=()
  collect_issues
  collect_branches
  collect_runs

  echo "Dispatch check: ${TERMS[*]}"
  echo ""
  print_verdict
  echo ""
  print_details
  echo ""
  if overlap_present; then
    if [ -n "${ACK_REASON:-}" ]; then
      record_ack "$ACK_REASON" "$(overlap_summary)"
      echo "Ack recorded in ${ACK_LOG} — dispatch proceeds: ${ACK_REASON}"
      exit 0
    fi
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

TERMS=()
ACK_REASON=""
FRESH=0
while [ $# -gt 0 ]; do
  case "$1" in
    --ack)
      [ $# -ge 2 ] || { echo "--ack needs a quoted reason" >&2; exit 2; }
      ACK_REASON="$2"; shift 2 ;;
    --fresh) FRESH=1; shift ;;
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
