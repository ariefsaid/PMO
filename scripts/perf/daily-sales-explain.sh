#!/usr/bin/env bash
# Plans and times of the two daily sales reads for one month on a large organisation (#3953). ERASES the local database.
# Test box only: scripts/test-box.sh box/<name> run scripts/with-db-lock.sh scripts/perf/daily-sales-explain.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
stack="$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)"
db="supabase_db_$stack"
scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -1
docker exec -i "$db" psql -U postgres -qX -v invoices=0 -v timesheet_lines=0 < <(cat scripts/perf/large-org-seed.sql scripts/perf/large-org-field-seed.sql) | tail -2
docker exec -i "$db" psql -U postgres -qX < scripts/perf/daily-sales-seed.sql | tail -2
docker exec -i "$db" psql -U postgres -qAtX -c 'vacuum analyze'
docker exec -i "$db" psql -h localhost -U supabase_admin -d postgres -qX -v min_ms="${DS_MIN_MS:-150}" < "${DS_SQL:-scripts/perf/daily-sales-explain.sql}" 2>&1
