#!/usr/bin/env bash
# Standing cross-org isolation proof (#612): throwaway tenants on the LOCAL / CI stack, then
# scripts/isolation-probe.sh twice — read mode, and write mode (PROBE_A_DISPOSABLE=1) — failing on any leak,
# probe error, a crashed probe, or a write probe that was skipped for lack of a disposable tenant A.
# Then three more kinds (#2383), each with its own floor: the database functions (isolation-functions.sql), the files in
# every storage bucket and the server functions (isolation-access-probe.mjs). It serves the functions for the run.
#   scripts/with-db-lock.sh scripts/isolation-proof.sh        # run (needs the local stack up)
#   scripts/isolation-proof.sh --self-test                    # prove the verdict logic can fail
# Never aimed at a hosted project: it refuses any API or database host that is not this machine.
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROBE="$SCRIPT_DIR/isolation-probe.sh"
A_ORG=a6120000-0000-4000-8000-00000000000a
B_ORG=a6120000-0000-4000-8000-00000000000b
# A floor on checks and a ceiling on skips, per mode (skips are probes the fixtures cannot fill: no seed row, or a
# table the copy could not write). More checks or fewer skips pass; a shrunk probe or more skips fail. Add probes
# for new or uncovered tables; never raise a bound.
# 0887 (#895): journal_entries, journal_entry_lines and journal_entry_authors add 3 read-mode skips (read mode never attempts the update; write mode runs it).
# void_subcontract_bill (#1671): read mode skips it (needs disposable tenant A, +1 skip); write mode runs it (+1 check, 0 skips).
# Since #2960 every table has a tenant A row. The read-mode skips are the write actions that write mode runs.
# Write mode also tries one insert and one delete on every organisation-scoped table (#2383): 404 of each, counted in the
# checks and held to their own floor. Read mode defers them all to write mode.
SKIPS_READ=86 SKIPS_WRITE=0 MIN_CHECKS_READ=1228 MIN_CHECKS_WRITE=2485 MIN_INSERTS_WRITE=404 MIN_DELETES_WRITE=404
# The kinds of #2383. Files: six actions in each of 19 buckets. Server functions: one check for each call in
# isolation-server-calls.json. Database functions: the ones called, and the ones whose answer the sweep judged. The
# sweep reads its list from the catalog, so these two floors leave room for functions that a migration removes.
MIN_FILES=114 MIN_SERVER=38 MIN_FUNCTIONS=1200 MIN_FUNCTIONS_JUDGED=1040
# Fixed ports, because the functions run in a container: the stand-in model answers on the first, nothing on the second.
MODEL_PORT=54399 LEDGER_ORIGIN=http://host.docker.internal:9

# judge <read|write> <probe exit code> <probe output file>: print the counts, return 0 only for a clean run.
judge(){
  local mode=$1 rc=$2 log=$3 line checks leaks errors skipped inserts deletes bad=0
  line=$(grep -E '^=== checks: [0-9]+ +leaks: [0-9]+ +probe_errors: [0-9]+ +skipped: [0-9]+ +inserts: [0-9]+ +deletes: [0-9]+' "$log" | tail -1)
  [ -n "$line" ] || { echo "isolation-proof[$mode]: probe printed no summary (rc=$rc): crashed or refused to run" >&2; return 1; }
  read -r checks leaks errors skipped inserts deletes <<< "$(sed -E 's/^=== checks: ([0-9]+) +leaks: ([0-9]+) +probe_errors: ([0-9]+) +skipped: ([0-9]+) +inserts: ([0-9]+) +deletes: ([0-9]+).*/\1 \2 \3 \4 \5 \6/' <<< "$line")"
  echo "isolation-proof[$mode]: checks=$checks leaks=$leaks probe_errors=$errors skipped=$skipped inserts=$inserts deletes=$deletes (probe rc=$rc)"
  local max_skips=$SKIPS_READ min_checks=$MIN_CHECKS_READ
  if [ "$mode" = write ]; then max_skips=$SKIPS_WRITE min_checks=$MIN_CHECKS_WRITE; fi
  [ "$checks" -ge "$min_checks" ] || { echo "  FAIL: $mode: $checks checks, below the floor of $min_checks. Add probes for the new or uncovered tables; do not raise the bound." >&2; bad=1; }
  [ "$skipped" -le "$max_skips" ] || { echo "  FAIL: $mode: $skipped skipped, above the ceiling of $max_skips. Add probes for the new or uncovered tables; do not raise the bound." >&2; bad=1; }
  [ "$leaks" = 0 ] || { echo "  FAIL: $leaks leak(s)" >&2; bad=1; }
  [ "$errors" = 0 ] || { echo "  FAIL: $errors probe error(s)" >&2; bad=1; }
  [ "$rc" = 0 ] || { echo "  FAIL: probe exit code $rc" >&2; bad=1; }
  if [ "$mode" = write ]; then
    [ "$inserts" -ge "$MIN_INSERTS_WRITE" ] || { echo "  FAIL: $inserts insert checks, below the floor of $MIN_INSERTS_WRITE" >&2; bad=1; }
    [ "$deletes" -ge "$MIN_DELETES_WRITE" ] || { echo "  FAIL: $deletes delete checks, below the floor of $MIN_DELETES_WRITE" >&2; bad=1; }
    if grep -q 'needs disposable tenant A' "$log"; then echo "  FAIL: a write probe was skipped for lack of a disposable tenant A" >&2; bad=1; fi
  fi
  [ "$bad" = 0 ]
}

# judge_line <label> <exit code> <log> <summary pattern> <name=min|name=max:N ...>: one number of the pattern for each
# name. Prints the counts, returns 0 only when the run ended well and every count is inside its bound.
judge_line(){
  local label=$1 rc=$2 log=$3 pattern=$4 line bound name want got bad=0 i=0 counts=''; shift 4
  line=$(grep -E "^$pattern\$" "$log" | tail -1)
  [ -n "$line" ] || { echo "isolation-proof[$label]: no summary (rc=$rc): crashed or refused to run" >&2; return 1; }
  for bound in "$@"; do
    i=$((i+1)); name=${bound%%=*} want=${bound#*=}
    got=$(sed -E "s/^$pattern\$/\\$i/" <<< "$line"); counts+=" $name=$got"
    case "$want" in
      max:*) [ "$got" -le "${want#max:}" ] || { echo "  FAIL: $label: $got $name, above ${want#max:}" >&2; bad=1; } ;;
      *) [ "$got" -ge "$want" ] || { echo "  FAIL: $label: $got $name, below the floor of $want" >&2; bad=1; } ;;
    esac
  done
  echo "isolation-proof[$label]:$counts (rc=$rc)"
  [ "$rc" = 0 ] || { echo "  FAIL: $label: exit code $rc" >&2; bad=1; }
  [ "$bad" = 0 ]
}
judge_functions(){ judge_line functions "$1" "$2" '=== functions called: ([0-9]+)  judged: ([0-9]+)  pending: ([0-9]+)  faults: ([0-9]+)  unlisted: ([0-9]+)' \
  called=$MIN_FUNCTIONS judged=$MIN_FUNCTIONS_JUDGED pending=0 faults=max:0 unlisted=max:0; }
judge_access(){ judge_line access "$1" "$2" '=== file checks: ([0-9]+)  buckets: ([0-9]+)  server checks: ([0-9]+)  leaks: ([0-9]+)  probe_errors: ([0-9]+)' \
  files=$MIN_FILES buckets=1 server=$MIN_SERVER leaks=max:0 probe_errors=max:0; }

# Every update, insert and delete deferred by the paired read run must have an actual denial in the write run.
paired_writes(){
  local read_log=$1 write_log=$2 action failed=0
  while IFS= read -r action; do
    [ -n "$action" ] || continue
    grep -Fqx "  EXPECTED-DENIAL  table $action" "$write_log" || { echo "  FAIL: paired write did not prove $action" >&2; failed=1; }
  done < <(sed -n 's/^  N\/A  \(.*\) — paired write run$/\1/p' "$read_log")
  [ "$failed" = 0 ]
}

# local_only <api|db> <url>: succeed only when the host parses as exactly 127.0.0.1, localhost or [::1].
local_only(){
  local host='(127\.0\.0\.1|localhost|\[::1\])'
  case "$1" in
    api) [[ $2 =~ ^http://$host:[0-9]+/?$ ]] ;;
    db) [[ $2 =~ ^postgres(ql)?://([^/@?#]*@)?$host:[0-9]+/[A-Za-z0-9_]+$ ]] ;;
  esac
}

self_test(){
  local d; d=$(mktemp -d) || exit 2; trap 'rm -rf "$d"' RETURN
  SKIPS_READ=3 SKIPS_WRITE=5 MIN_CHECKS_READ=40 MIN_CHECKS_WRITE=40 MIN_INSERTS_WRITE=7 MIN_DELETES_WRITE=6
  local fails=0 n=0
  # t <pass|fail> <mode> <probe rc> <checks> <leaks> <errors> <skips> [extra log line] [inserts] [deletes]
  t(){
    n=$((n+1)); printf '%b=== checks: %s  leaks: %s  probe_errors: %s  skipped: %s  inserts: %s  deletes: %s\n' "${8:-}" "$4" "$5" "$6" "$7" "${9:-7}" "${10:-6}" > "$d/$n"
    judge "$2" "$3" "$d/$n" >/dev/null 2>&1; local got=$?
    if { [ "$1" = pass ] && [ $got != 0 ]; } || { [ "$1" = fail ] && [ $got = 0 ]; }; then echo "self-test FAIL: $2 rc=$3 checks=$4 leaks=$5 errors=$6 skips=$7 inserts=${9:-7} deletes=${10:-6} expected $1" >&2; fails=1; fi
  }
  t pass read 0 40 0 0 3;  t pass write 0 40 0 0 5; t pass read 0 41 0 0 3; t pass write 0 41 0 0 5
  t fail read 1 40 1 0 3;  t fail write 0 40 1 0 5          # leak
  t fail read 4 40 0 2 3;  t fail read 0 40 0 2 3           # probe error
  t fail read 0 0 0 0 3;   t fail read 0 39 0 0 3; t fail write 0 39 0 0 5   # no checks / the probe shrank
  t fail read 0 40 0 0 4;  t pass read 0 40 0 0 2           # a skip above the ceiling fails, below passes
  t fail write 0 40 0 0 6; t pass write 0 40 0 0 4
  t fail write 0 40 0 0 5 '' 6 6; t fail write 0 40 0 0 5 '' 7 5   # inserts or deletes below their own floor
  t pass write 0 40 0 0 5 '' 8 7; t pass read 0 40 0 0 3 '' 0 0      # above it passes; read mode tries none
  t fail read 3 40 0 0 3                                    # probe exit code
  t fail write 0 40 0 0 5 '  SKIPPED  t update - needs disposable tenant A\n'; t pass read 0 40 0 0 3 '  SKIPPED  t update - needs disposable tenant A\n'
  printf 'curl: (7) refused\n' > "$d/none"; judge read 2 "$d/none" >/dev/null 2>&1 && { echo 'self-test FAIL: crashed probe passed' >&2; fails=1; }
  printf '=== checks: 40  leaks: 0  probe_errors: 0  skipped: 0\n' > "$d/uncounted"
  judge write 0 "$d/uncounted" >/dev/null 2>&1 && { echo 'self-test FAIL: a result line without insert and delete counts passed' >&2; fails=1; }
  MIN_FILES=12 MIN_SERVER=3 MIN_FUNCTIONS=9 MIN_FUNCTIONS_JUDGED=7
  k(){ # k <pass|fail> <functions|access> <exit code> <summary line>
    printf '%s\n' "$4" > "$d/kind"; "judge_$2" "$3" "$d/kind" >/dev/null 2>&1; local got=$?
    if { [ "$1" = pass ] && [ $got != 0 ]; } || { [ "$1" = fail ] && [ $got = 0 ]; }; then echo "self-test FAIL: $2 rc=$3 '$4' expected $1" >&2; fails=1; fi
  }
  fn(){ printf '=== functions called: %s  judged: %s  pending: %s  faults: %s  unlisted: %s' "$@"; }
  ac(){ printf '=== file checks: %s  buckets: %s  server checks: %s  leaks: %s  probe_errors: %s' "$@"; }
  k pass functions 0 "$(fn 9 7 2 0 0)"; k fail functions 0 "$(fn 8 7 1 0 0)"; k fail functions 0 "$(fn 9 6 3 0 0)"   # fewer called or judged
  k fail functions 0 "$(fn 9 7 1 1 0)"; k fail functions 0 "$(fn 9 7 2 0 1)"; k fail functions 3 "$(fn 9 7 2 0 0)"; k fail functions 0 ''
  k pass access 0 "$(ac 12 2 3 0 0)"; k fail access 0 "$(ac 11 2 3 0 0)"; k fail access 0 "$(ac 12 2 2 0 0)"         # fewer files or server functions
  k fail access 0 "$(ac 12 2 3 1 0)"; k fail access 0 "$(ac 12 2 3 0 1)"; k fail access 1 "$(ac 12 2 3 0 0)"; k fail access 0 ''
  local kind
  for kind in update insert delete; do
    printf '  N/A  sample %s — paired write run\n' "$kind" > "$d/paired-read"
    printf '  EXPECTED-DENIAL  table sample %s\n' "$kind" > "$d/paired-write"
    paired_writes "$d/paired-read" "$d/paired-write" >/dev/null 2>&1 || { echo 'self-test FAIL: paired '"$kind"' proof rejected' >&2; fails=1; }
    : > "$d/paired-write"
    if paired_writes "$d/paired-read" "$d/paired-write" >/dev/null 2>&1; then echo 'self-test FAIL: missing write '"$kind"' passed' >&2; fails=1; fi
  done
  lo(){ # lo <pass|fail> <api|db> <url>
    local_only "$2" "$3"; local got=$?
    if { [ "$1" = pass ] && [ $got != 0 ]; } || { [ "$1" = fail ] && [ $got = 0 ]; }; then echo "self-test FAIL: host guard $2 $3 expected $1" >&2; fails=1; fi
  }
  lo pass api http://127.0.0.1:54321;  lo pass api http://localhost:54321/;  lo pass api 'http://[::1]:54321'
  lo fail api https://example.supabase.co;  lo fail api http://localhost:x@other.example/;  lo fail api http://127.0.0.1.other.example:54321
  lo fail api http://127.0.0.1:54321@other.example;  lo fail api ''
  lo pass db postgresql://postgres:postgres@127.0.0.1:54322/postgres;  lo pass db 'postgres://u@[::1]:54322/postgres'
  lo fail db postgresql://postgres:pw@db.example.supabase.co:5432/postgres;  lo fail db 'postgresql://postgres@127.0.0.1:54322/postgres?host=other.example'
  lo fail db postgresql://127.0.0.1:x@other.example:5432/postgres;  lo fail db ''
  [ "$fails" = 0 ] && echo "isolation-proof self-test: ok (verdicts redden on leak, error, crash, shrunk probe, check, insert or delete below its floor, skip above the ceiling, skipped write probes, and on each count of the files, the server functions and the database functions; host guard refuses non-loopback)"
  return $fails
}

[ "${1:-}" != --self-test ] || { self_test && node "$SCRIPT_DIR/isolation-access-probe.mjs" --self-test; exit $?; }

command -v jq >/dev/null && command -v curl >/dev/null || { echo 'isolation-proof: jq and curl are required' >&2; exit 2; }
# Nothing from the caller's shell may stand in for the local stack's values, and no probe knob may shrink the run.
unset API_URL ANON_KEY SERVICE_ROLE_KEY DB_URL RPC_ONLY ISOLATION_VALIDATE_ONLY PROBE_A_DISPOSABLE TABLES_JSON PAIRED_READ_WRITE ACCESS_DEBUG
eval "$(cd "$SCRIPT_DIR/.." && supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY|DB_URL)=')"
for v in API_URL ANON_KEY SERVICE_ROLE_KEY DB_URL; do [ -n "${!v:-}" ] || { echo "isolation-proof: local stack not running ($v missing)" >&2; exit 2; }; done
local_only api "$API_URL" && local_only db "$DB_URL" || { echo 'isolation-proof: refusing a host that is not this machine' >&2; exit 2; }

if command -v psql >/dev/null; then sql(){ psql "$DB_URL" -X -At -q -v ON_ERROR_STOP=1 "$@"; }
else sql(){ docker exec -i "${SUPABASE_DB_CONTAINER:-supabase_db_pmo-portal}" psql -U postgres -d postgres -X -At -q -v ON_ERROR_STOP=1 "$@"; }; fi
# The server functions must answer, so run again inside the script that serves them. The address of the ledger is a closed port.
if [ "${ISOLATION_SERVED:-}" != 1 ]; then
  cd "$SCRIPT_DIR/.." && ISOLATION_SERVED=1 EXTERNAL_CONNECT_ENABLED=true SITE_URL=http://127.0.0.1:3000 ERPNEXT_LOCAL_BENCH_ORIGINS=$LEDGER_ORIGIN \
    LOCAL_BENCH_KEY=isolation LOCAL_BENCH_SECRET=isolation AGENT_MODEL_BASE_URL="http://host.docker.internal:$MODEL_PORT" AGENT_MODEL_API_KEY=local AGENT_MODEL_ID=echo \
    exec scripts/serve-functions.sh -- "$SCRIPT_DIR/isolation-proof.sh"
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/isolation-proof.XXXXXX") || exit 2
b_password=$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')Aa1
fixtures(){ sql -v action="$1" -v b_password="$b_password" < "$SCRIPT_DIR/isolation-fixtures.sql"; }
cleanup(){
  fixtures down >/dev/null 2>&1
  # The access probe removes its files itself. After a crash the records of those files go here.
  sql -c "set session_replication_role = replica; delete from storage.objects where name like '%$A_ORG/%' or name like '%$B_ORG/%'" >/dev/null 2>&1
  left=$(sql -c "select (select count(*) from organizations where id in ('$A_ORG','$B_ORG')) + (select count(*) from auth.users where id in ('a6120000-0000-4000-8000-0000000000a1', 'a6120000-0000-4000-8000-0000000000b1')) + (select count(*) from auth.sessions where user_id = 'a6120000-0000-4000-8000-0000000000b1')" 2>/dev/null)
  rm -rf "$work"
  [ "$left" = 0 ] || { echo "isolation-proof: fixtures not fully removed (left=$left)" >&2; exit 5; }
}
trap cleanup EXIT

fixtures up | sed 's/^ISO-COPY-SKIPPED /  copy skipped: /' | cut -c1-200 || exit 2
# The match children must be visible through their real parents to A before B's denial can prove isolation.
sql <<'SQL' || exit 2
begin;
select set_config('request.jwt.claims', '{"sub":"a6120000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.procurement_receipt_lines where receipt_id = 'a6120000-0000-4000-8000-0000000000e3') <> 1
     or (select count(*) from public.procurement_bill_matches where invoice_id = 'a6120000-0000-4000-8000-0000000000e5') <> 1
     or (select count(*) from public.procurement_bill_match_lines where invoice_id = 'a6120000-0000-4000-8000-0000000000e5') <> 1
     or (select count(*) from public.bill_match_exceptions where invoice_id = 'a6120000-0000-4000-8000-0000000000e5') <> 1 then
    raise exception 'three-way match isolation fixtures are not visible to their owner';
  end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"a6120000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.org_three_way_match_settings where org_id = 'a6120000-0000-4000-8000-00000000000b') <> 1
     or (select count(*) from public.procurement_receipt_lines where receipt_id = 'a6120000-0000-4000-8000-0000000000b5') <> 1
     or (select count(*) from public.procurement_bill_matches where invoice_id = 'a6120000-0000-4000-8000-0000000000b6') <> 1
     or (select count(*) from public.procurement_bill_match_lines where invoice_id = 'a6120000-0000-4000-8000-0000000000b6') <> 1
     or (select count(*) from public.bill_match_exceptions where invoice_id = 'a6120000-0000-4000-8000-0000000000b6') <> 1 then
    raise exception 'three-way match isolation fixtures are not visible to B';
  end if;
end $$;
do $$ begin
  if (select count(*) from public.procurement_receipt_lines where receipt_id = 'a6120000-0000-4000-8000-0000000000e3') <> 0
     or (select count(*) from public.procurement_bill_matches where invoice_id = 'a6120000-0000-4000-8000-0000000000e5') <> 0
     or (select count(*) from public.procurement_bill_match_lines where invoice_id = 'a6120000-0000-4000-8000-0000000000e5') <> 0
     or (select count(*) from public.bill_match_exceptions where invoice_id = 'a6120000-0000-4000-8000-0000000000e5') <> 0 then
    raise exception 'three-way match isolation fixtures are visible to another organization';
  end if;
end $$;
rollback;
SQL
# Sign B in with its password (never printed).
sign_in(){
  code=$(curl -sS -o "$work/login" -w '%{http_code}' -H "apikey: $ANON_KEY" -H 'Content-Type: application/json' \
    -d "$(jq -nc --arg p "$b_password" '{email:"isolation-proof-b@example.invalid",password:$p}')" "$API_URL/auth/v1/token?grant_type=password")
  [ "$code" = 200 ] || { echo "isolation-proof: B sign-in failed (HTTP $code)" >&2; exit 2; }
  JWT_B=$(jq -er .access_token "$work/login") || exit 2
}
sign_in
node "$SCRIPT_DIR/check-isolation-denominator.mjs" --emit "$work/denominator.json" || exit 2
# One A row id per applicable table the fixtures filled; the probe verifies each belongs to A before using it.
rows_sql=$(jq -r --arg a "$A_ORG" '[.tables[]|select(.by_id=="applicable" and .has_org)|"select jsonb_build_object('"'"'table'"'"','"'"'\(.table)'"'"','"'"'pk'"'"','"'"'\(.pk)'"'"','"'"'id'"'"',(select \"\(.pk)\" from public.\"\(.table)\" where org_id='"'"'\($a)'"'"' limit 1)) as r"]|join(" union all ")' "$work/denominator.json")
# The acceptance check also needs the work order and one line of the record it aims at.
sql -c "select coalesce(jsonb_agg(case when r->>'table' = 'work_order_acceptances' then r || jsonb_build_object(
    'work_order_id', (select work_order_id from public.work_order_acceptances where id::text = r->>'id'),
    'lines', jsonb_build_array(jsonb_build_object('boq_item_id', 'a6120000-0000-4000-8000-0000000000d3', 'quantity', 1))) else r end), '[]') from ($rows_sql) q where r->>'id' is not null" > "$work/rows" || exit 2
[ -s "$work/rows" ] && jq -e 'length>0' "$work/rows" >/dev/null || { echo 'isolation-proof: fixtures produced no tenant A rows' >&2; exit 2; }
echo "isolation-proof: tenant A rows for $(jq length "$work/rows") tables"

export BASE="$API_URL" ANON="$ANON_KEY" SERVICE="$SERVICE_ROLE_KEY" JWT_B A_ORG B_ORG A_ROWS_JSON="$work/rows" STRICT=0 PROBE_JOBS=4
fail=0
for mode in read write; do
  if [ "$mode" = write ]; then export PROBE_A_DISPOSABLE=1; unset PAIRED_READ_WRITE; else unset PROBE_A_DISPOSABLE; export PAIRED_READ_WRITE=1; fi
  "$PROBE" > "$work/$mode.log" 2>&1; rc=$?
  grep -E 'LEAK|PROBE-ERROR|SKIPPED' "$work/$mode.log" | sort | uniq -c | sort -rn
  judge "$mode" "$rc" "$work/$mode.log" || fail=1
  { echo "isolation-proof[$mode]: $(grep -E '^=== checks' "$work/$mode.log" | tail -1)"; } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
done
paired_writes "$work/read.log" "$work/write.log" || fail=1
echo "isolation-proof: tables took ${SECONDS}s"

# kind <functions|access> <log>: print what is wrong, judge the counts, add them to the job summary.
kind(){
  grep -E '^(FAULT|UNLISTED|GONE|note:|psql|ERROR)|LEAK|PROBE-ERROR|^Error' "$2"
  "judge_$1" "$rc" "$2" || fail=1
  echo "isolation-proof[$1]: $(grep -E '^=== ' "$2" | tail -1)" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  echo "isolation-proof: $1 took $((SECONDS - start))s"
}
# The probes above changed A and B, so build both again: the sweep then sees the same rows in every run.
start=$SECONDS
fixtures down >/dev/null && fixtures up >/dev/null || exit 2
sql -v pending="$(cat "$SCRIPT_DIR/isolation-functions-pending.txt")" < "$SCRIPT_DIR/isolation-functions.sql" > "$work/functions.log" 2>&1; rc=$?
kind functions "$work/functions.log"

start=$SECONDS
sql < "$SCRIPT_DIR/isolation-access.sql" > "$work/access.json" || exit 2
sign_in
ACCESS_JSON="$work/access.json" MODEL_PORT=$MODEL_PORT node "$SCRIPT_DIR/isolation-access-probe.mjs" > "$work/access.log" 2>&1; rc=$?
kind access "$work/access.log"
exit $fail
