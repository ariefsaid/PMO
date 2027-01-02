#!/usr/bin/env bash
# Two real sessions on payment requests. A pgTAP file has one session, so it cannot show what a wait or a race does.
#   1. Two sends at the same moment take two numbers in sequence. A third send that fails takes none, and the next send leaves no gap.
#   2. Two sends of the same supplier invoice at the same moment: one of two sends at the same moment is refused.
#   3. A send and a direct bill of the same supplier invoice at the same moment: one of them is refused.
# Each race is made certain: the first session holds its transaction open until pg_stat_activity shows the second one waiting for a lock.
# It makes its own organisation in the LOCAL database and removes it again. It never runs against another host.
#   scripts/with-db-lock.sh scripts/test-payment-request-concurrency.sh
set -euo pipefail
DB_URL="${PAYMENT_REQUEST_TEST_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
case "$DB_URL" in *@127.0.0.1:*|*@localhost:*) ;; *) echo "refusing: this script writes to a local database only" >&2; exit 2 ;; esac
if command -v psql >/dev/null 2>&1; then q() { psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }
else
  box="$(docker ps --format '{{.Names}}' | grep -m1 '^supabase_db_')"
  q() { docker exec -i "$box" psql -U postgres -X -q -At -v ON_ERROR_STOP=1 "$@"; }
fi
tmp="$(mktemp -d)"; failed=0
id() { printf '32390000-0000-0000-0000-%012s' "$1" | tr ' ' '0'; }
ORG="$(id 0a)"; PM="$(id a3)"; A="$(id a5)"; B="$(id a6)"; FIN="$(id a4)"; SUP="$(id d1)"; PROJECT="$(id 81)"; PURCHASE="$(id c1)"; OTHER="$(id c2)"
clean() {
  q >/dev/null <<SQL
begin;
set local session_replication_role = replica;
do \$\$ declare t text; begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
            where c.table_schema = 'public' and c.column_name = 'org_id' and c.data_type = 'uuid' and x.table_type = 'BASE TABLE' loop
    execute format('delete from public.%I where org_id = %L', t, '$ORG');
  end loop;
end \$\$;
delete from public.organizations where id = '$ORG';
delete from auth.users where id in ('$PM', '$A', '$B', '$FIN');
commit;
SQL
}
ready_was="$(q -c 'select checks_ready from public.payment_request_release')"
finish() { clean || true; q -c "update public.payment_request_release set checks_ready = '$ready_was'" || true; rm -rf "$tmp"; }
trap finish EXIT
ok() { if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "not ok - $1 (have: $2, want: $3)"; failed=1; fi; }

clean
q >/dev/null <<SQL
begin;
insert into public.organizations (id, name, default_currency, default_timezone) values ('$ORG', 'PRQ two sessions', 'IDR', 'UTC');
insert into auth.users (id, email) values ('$PM', 'prq2-pm@example.com'), ('$A', 'prq2-a@example.com'), ('$B', 'prq2-b@example.com'), ('$FIN', 'prq2-fin@example.com');
insert into public.profiles (id, org_id, full_name, email, role, status) values ('$PM', '$ORG', 'Manager', 'prq2-pm@example.com', 'Project Manager', 'active'), ('$A', '$ORG', 'First', 'prq2-a@example.com', 'Engineer', 'active'),
  ('$B', '$ORG', 'Second', 'prq2-b@example.com', 'Engineer', 'active'), ('$FIN', '$ORG', 'Finance', 'prq2-fin@example.com', 'Finance', 'active');
insert into public.projects (id, org_id, name, status, project_manager_id) values ('$PROJECT', '$ORG', 'Site', 'Ongoing Project', '$PM');
insert into public.companies (id, org_id, name, type) values ('$SUP', '$ORG', 'Supplier', 'Vendor');
set local session_replication_role = replica;
insert into public.procurements (id, org_id, project_id, title, requested_by_id, status, vendor_id, total_value, approved_total_value, currency, approved_by_id, pr_number)
values ('$PURCHASE', '$ORG', '$PROJECT', 'Approved purchase', '$A', 'Approved', '$SUP', 1000, 1000, 'IDR', '$PM', 'PR-1'),
  ('$OTHER', '$ORG', '$PROJECT', 'Another purchase', '$B', 'Approved', '$SUP', 1000, 1000, 'IDR', '$PM', 'PR-2');
set local session_replication_role = origin;
-- The settings row exists before the race, so the wait is the one on the number and not the one on a first insert of the row.
insert into public.payment_request_settings (org_id) values ('$ORG');
update public.payment_request_release set checks_ready = true;
update public.organizations set payment_requests_enabled = true where id = '$ORG';
commit;
SQL

as() { echo "select set_config('request.jwt.claims', '{\"sub\":\"$1\",\"role\":\"authenticated\"}', false) is null; set role authenticated;"; }
draft() { # person, invoice number, amount, purchase (none: the send makes one)
  { as "$1"; echo "select payment_request_save_draft(jsonb_build_object('doc_kind', 'goods', 'amount', $3, 'tax_treatment', 'inclusive', 'description', 'A pump', 'invoice_number', '$2', 'supplier_id', '$SUP', 'project_id', '$PROJECT', 'procurement_id', nullif('${4:-}', '')))->>'id';"; } | q | tail -1
}
send() { echo "select 'sent ' || (payment_request_send('$1')->>'number');"; }
bill() { echo "select 'billed ' || (create_procurement_invoice('$PURCHASE', 'Received', '2027-01-02', '$1', 5, p_tax_treatment => 'inclusive', p_tax_amount => 0)).reference_number;"; }
# race <first person> <first sql> <second person> <second sql>: the answers of both, the first one holding its locks until the second one waits.
race() {
  mkfifo "$tmp/first.in"
  q -v ON_ERROR_STOP=0 < "$tmp/first.in" > "$tmp/first.out" 2>&1 & local first=$!
  exec 7> "$tmp/first.in"
  { as "$1"; echo "set application_name = 'prq_first'; begin;"; echo "$2"; echo "\\echo held"; } >&7
  for _ in $(seq 100); do grep -q '^held' "$tmp/first.out" && break; sleep 0.1; done
  { as "$3"; echo "set application_name = 'prq_second';"; echo "$4"; } | q -v ON_ERROR_STOP=0 > "$tmp/second.out" 2>&1 & local second=$!
  waited=no
  for _ in $(seq 100); do
    [ "$(q -c "select count(*) from pg_stat_activity where application_name = 'prq_second' and wait_event_type = 'Lock'")" = 1 ] && { waited=yes; break; }
    kill -0 "$second" 2>/dev/null || break
    sleep 0.1
  done
  echo "commit;" >&7; exec 7>&-
  wait "$first" || true; wait "$second" || true
  rm "$tmp/first.in"
  first_says="$(grep -oE '^(sent|billed) .*|PR_[A-Z_]+' "$tmp/first.out" | head -1 || true)"; second_says="$(grep -oE '^(sent|billed) .*|PR_[A-Z_]+' "$tmp/second.out" | head -1 || true)"
}

# On two approved purchases, so the only thing the two sends share is the number.
r1="$(draft "$A" N-1 10 "$PURCHASE")"; r2="$(draft "$B" N-2 10 "$OTHER")"; r3="$(draft "$A" N-3 10)"; r4="$(draft "$B" N-4 10)"
race "$A" "$(send "$r1")" "$B" "$(send "$r2")"
ok "the second send waits for the number of the first" "$waited" yes
ok "two sends at the same moment take two numbers in sequence" "$first_says, $second_says" "sent 0001, sent 0002"
failed_send="$({ as "$A"; echo "begin;"; send "$r3"; echo "select 1/0;"; } | q 2>&1 || true)"
ok "a third send took a number and then failed" "$(grep -c 'division by zero' <<<"$failed_send") $(grep -c 'sent 0003' <<<"$failed_send")" "1 1"
ok "the next send leaves no gap" "$({ as "$B"; send "$r4"; } | q | tail -1)" "sent 0003"
ok "no number repeats and the failed request is a draft" "$(q -c "select string_agg(coalesce(number, '-') || ' ' || status, ', ' order by number nulls last) from public.payment_requests where org_id = '$ORG'")" \
  "0001 waiting, 0002 waiting, 0003 waiting, - draft"

d1="$(draft "$A" 'KW/Jan-7' 10)"; d2="$(draft "$B" 'kw/jan-7' 10)"
race "$A" "$(send "$d1")" "$B" "$(send "$d2")"
ok "one of two sends at the same moment is refused" "$waited: $first_says, $second_says" "yes: sent 0004, PR_DUPLICATE_INVOICE"

d3="$(draft "$A" 'KW/Jan-8' 10)"
race "$FIN" "$(bill 'KW/Jan-8')" "$A" "$(send "$d3")"
ok "a direct bill first: the send is refused" "$waited: $first_says, $second_says" "yes: billed KW/Jan-8, PR_DUPLICATE_INVOICE"
d4="$(draft "$A" 'KW/Jan-9' 10)"
race "$A" "$(send "$d4")" "$FIN" "$(bill 'KW/Jan-9')"
ok "a send first: the direct bill is refused" "$waited: $first_says, $second_says" "yes: sent 0005, PR_DUPLICATE_INVOICE"

[ "$failed" = 0 ] && echo "payment request concurrency: all passed" || { echo "payment request concurrency: FAILED" >&2; exit 1; }
