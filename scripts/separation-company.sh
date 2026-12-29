#!/usr/bin/env bash
# The throwaway company that the company separation test aims at (#2921, #2960). It holds the made-up records of
# isolation-fixtures.sql, so no client or demo company is ever the target.
#   scripts/separation-company.sh build <dir>             # local stack only: writes <dir>/load.sql and <dir>/rows.json
#   scripts/separation-company.sh load-local <dir>        # rehearse the load on the local stack
#   scripts/separation-company.sh remove-local            # remove it from the local stack
#   OWNER_OK="<words>" scripts/separation-company.sh load-prod <dir>   # create or refresh it in production
#   scripts/separation-company.sh judge <probe log>       # fail on a leak, an error, a missing company or more skips
# The local stack must hold the migrations of the release. Refresh it on every release: a new table then has its row.
set -euo pipefail
cd "$(dirname "$0")/.."
A=a6120000-0000-4000-8000-00000000000a
# The made-up company holds a record of every kind, so nothing may skip. Add a row to isolation-fixtures.sql for a new
# table, never raise a number.
MAX_SKIPS=0 MIN_CHECKS=2485 MIN_INSERTS=404 MIN_DELETES=404 MAX_EMPTY_TABLES=0
usage(){ sed -n '4,8p' "$0" >&2; exit 2; }
cmd="${1:-}"; dir="${2:-}"
local_psql(){ docker exec -i "${SUPABASE_DB_CONTAINER:-supabase_db_pmo-portal}" psql -U postgres -d postgres -XqAt -v ON_ERROR_STOP=1 "$@"; }
[ "$cmd" = remove-local ] || [ "$cmd" = --self-test ] || [ -n "$dir" ] || usage
# After the rows are in, prove that every link of the company resolves, then commit.
finish(){ sed -n '/^create function pg_temp.broken_links/,/^end \$\$;/p' scripts/separation-company-export.sql
  cat <<'SQL'
do $$ begin if exists (select 1 from pg_temp.broken_links(false)) then raise exception 'separation company: broken links'; end if; end $$;
select 'separation company loaded: ' || name || ', ' || lifecycle_state from public.organizations where id = 'a6120000-0000-4000-8000-00000000000a';
commit;
SQL
}

case "$cmd" in
build)
  mkdir -p "$dir"
  if [ -z "${SEPARATION_LOCKED:-}" ]; then SEPARATION_LOCKED=1 exec scripts/with-db-lock.sh "$0" build "$dir"; fi
  trap 'local_psql -v action=down -v b_password=x < scripts/isolation-fixtures.sql >/dev/null' EXIT
  local_psql -v action=up -v b_password="$(openssl rand -hex 12)Aa1" < scripts/isolation-fixtures.sql >/dev/null
  local_psql < scripts/separation-company-export.sql | grep '^insert into ' > "$dir/rows.sql"
  { cat scripts/separation-company-load.sql "$dir/rows.sql"; finish; } > "$dir/load.sql"
  node scripts/check-isolation-denominator.mjs --emit "$dir/denominator.json" >/dev/null
  # One row id per table, taken from the rows themselves.
  python3 - "$dir" "$MAX_EMPTY_TABLES" <<'PY'
import json, re, sys
d = sys.argv[1]
rows = {}
for line in open(f'{d}/rows.sql'):
    m = re.match(r"insert into public\.\"?(\w+)\"? .*?jsonb_populate_recordset\(null::public\.\"?\w+\"?, E?'(.*)'::jsonb\);$", line.rstrip('\n'))
    if m:
        body = m[2].replace("''", "'")
        if ", E'" in line: body = body.replace('\\\\', '\\')
        rows[m[1]] = json.loads(body)
tables = [t for t in json.load(open(f'{d}/denominator.json'))['tables'] if t['has_org'] and t['by_id'] == 'applicable']
out = [{'table': t['table'], 'pk': t['pk'], 'id': rows[t['table']][0][t['pk']]} for t in tables if t['table'] in rows]
# The acceptance check needs the work order and one line of the record it aims at.
for r in out:
    if r['table'] == 'work_order_acceptances':
        r['work_order_id'] = rows[r['table']][0]['work_order_id']
        r['lines'] = [{'boq_item_id': rows['boq_items'][0]['id'], 'quantity': 1}]
json.dump(out, open(f'{d}/rows.json', 'w'))
print(f"separation company: {sum(map(len, rows.values()))} records, a row for {len(out)} of {len(tables)} tables")
if len(tables) - len(out) > int(sys.argv[2]):
    sys.exit("separation company: a new table has no made-up record. Add one to scripts/isolation-fixtures.sql, with parents that exist. Empty: "
             + ", ".join(t['table'] for t in tables if t['table'] not in rows))
PY
  rm -f "$dir/rows.sql" "$dir/denominator.json" ;;
load-local) scripts/with-db-lock.sh docker exec -i "${SUPABASE_DB_CONTAINER:-supabase_db_pmo-portal}" psql -U postgres -d postgres -XqAt < "$dir/load.sql" ;;
remove-local) { cat scripts/separation-company-load.sql; echo 'commit;'; } | local_psql ;;
load-prod)
  [ -n "${OWNER_OK:-}" ] || { echo 'OWNER_OK is required: this writes the throwaway company to production' >&2; exit 1; }
  grep -q "$A" "$dir/load.sql" || { echo 'build it first' >&2; exit 1; }
  . supabase/op.prod.env
  OP_GET="$(command -v op-get.sh || echo "$HOME/.local/bin/op-get.sh")"
  for _ in 1 2 3; do U="$("$OP_GET" "$OP_PROD_ITEM" "$OP_PROD_VAULT" "$OP_PROD_FIELD" 2>/dev/null)" && [ -n "$U" ] && break; sleep 5; done
  [ -n "${U:-}" ] || { echo 'the production address could not be read from 1Password' >&2; exit 2; }
  export U
  docker run --rm -i -e U postgres:17-alpine sh -c 'psql "$U" -XqAt -v ON_ERROR_STOP=1 -f -' < "$dir/load.sql" 2>&1 | sed -E 's#postgres(ql)?://[^ ]*#<address>#g' ;;
judge)
  line="$(grep -E '^=== checks: [0-9]+ +leaks: [0-9]+ +probe_errors: [0-9]+ +skipped: [0-9]+ +inserts: [0-9]+ +deletes: [0-9]+' "$dir" | tail -1)"
  [ -n "$line" ] || { echo 'company separation: the test did not finish' >&2; exit 1; }
  read -r checks leaks errors skips inserts deletes <<< "$(sed -E 's/[^0-9]+/ /g' <<< "$line")"
  bad=0
  [ "$leaks" = 0 ] || { echo "company separation: $leaks leak(s)" >&2; bad=1; }
  [ "$errors" = 0 ] || { echo "company separation: $errors check(s) could not run" >&2; bad=1; }
  ! grep -q 'needs disposable tenant A' "$dir" || { echo 'company separation: the throwaway company was not used' >&2; bad=1; }
  [ "$skips" -le "$MAX_SKIPS" ] || { echo "company separation: $skips skips, more than $MAX_SKIPS: a new table has no made-up record" >&2; bad=1; }
  [ "$checks" -ge "$MIN_CHECKS" ] || { echo "company separation: $checks checks, fewer than $MIN_CHECKS" >&2; bad=1; }
  [ "$inserts" -ge "$MIN_INSERTS" ] || { echo "company separation: $inserts insert checks, fewer than $MIN_INSERTS" >&2; bad=1; }
  [ "$deletes" -ge "$MIN_DELETES" ] || { echo "company separation: $deletes delete checks, fewer than $MIN_DELETES" >&2; bad=1; }
  [ "$bad" = 0 ] && echo "company separation: PASS, $checks checks, no leak, $skips kinds of check without a made-up record"
  exit "$bad" ;;
--self-test)
  d="$(mktemp -d)"; trap 'rm -rf "$d"' EXIT
  t(){ printf '%b=== checks: %s  leaks: %s  probe_errors: %s  skipped: %s  inserts: %s  deletes: %s\n' "${6:-}" "$2" "$3" "$4" "$5" "${7:-$MIN_INSERTS}" "${8:-$MIN_DELETES}" > "$d/log"
    if "$0" judge "$d/log" >/dev/null 2>&1; then got=pass; else got=fail; fi
    [ "$got" = "$1" ] || { echo "self-test FAIL: $*" >&2; exit 1; }; }
  t pass $MIN_CHECKS 0 0 $MAX_SKIPS; t fail $MIN_CHECKS 1 0 0; t fail $MIN_CHECKS 0 1 0
  t fail $MIN_CHECKS 0 0 $((MAX_SKIPS + 1)); t fail $((MIN_CHECKS - 1)) 0 0 0
  t fail $MIN_CHECKS 0 0 1 'SKIPPED x update — needs disposable tenant A\n'
  t fail $MIN_CHECKS 0 0 0 '' $((MIN_INSERTS - 1)); t fail $MIN_CHECKS 0 0 0 '' $MIN_INSERTS $((MIN_DELETES - 1))
  : > "$d/empty"; ! "$0" judge "$d/empty" >/dev/null 2>&1 || { echo 'self-test FAIL: an unfinished test passed' >&2; exit 1; }
  echo 'separation-company self-test: ok' ;;
*) usage ;;
esac
