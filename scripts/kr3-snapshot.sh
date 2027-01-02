#!/usr/bin/env bash
#
# kr3-snapshot.sh — writes supabase/tests/fixtures/kr3_expected.inc: the project cost figures of the local database, which
# 3222_kr3_no_change.test.sql compares with. It rolls back its seed, so the database stays as it was.
#
#   scripts/kr3-snapshot.sh
#
# Run it only on a revision whose figures are the ones to keep. Running it after a change to project cost hides that change.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -n "${PMO_DB_LOCK_HELD:-}" ] || exec scripts/with-db-lock.sh scripts/kr3-snapshot.sh

fixtures=supabase/tests/fixtures
new="$(mktemp)"
trap 'rm -f "$new"' EXIT
{
  echo '\o /dev/null'
  echo 'begin;'
  cat "$fixtures/kr3_seed.inc" "$fixtures/kr3_snapshot.inc"
  cat <<'SQL'
\o
select '-- kr3_expected.inc: written by scripts/kr3-snapshot.sh. Do not edit by hand.' || E'\n'
    || 'create temp table kr3_expected (org text, reader text, as_role text, item text, value text);';
select format(E'insert into kr3_expected select %L, %L, %L, v.* from (values\n%s) v(item, value);', org, reader, as_role,
              string_agg(format('(%L,%L)', item, value), E',\n' order by item collate "C", value collate "C"))
  from kr3_actual group by org, reader, as_role order by org collate "C", reader collate "C", as_role collate "C";
rollback;
SQL
} | docker exec -i "${SUPABASE_DB_CONTAINER:-supabase_db_pmo-portal}" psql -U postgres -d postgres -XqAt -v ON_ERROR_STOP=1 > "$new"
cat "$new" > "$fixtures/kr3_expected.inc"
echo "kr3-snapshot: $(grep -c "^('" "$fixtures/kr3_expected.inc") figures in $fixtures/kr3_expected.inc"
