#!/usr/bin/env bash
# Cross-org probes use the reviewed expectations in the isolation-probe-denominator.d/ fragments (unioned).
# Writes require a dedicated disposable tenant A; never use a client org.
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
for name in BASE ANON SERVICE JWT_B A_ORG B_ORG A_ROWS_JSON; do
  [ -n "${!name:-}" ] || { echo "isolation-probe: required input missing: $name" >&2; exit 2; }
done
node "$SCRIPT_DIR/check-isolation-denominator.mjs" --validate-inputs || exit $?
[ "$A_ORG" != "$B_ORG" ] || { echo 'isolation-probe: tenant A and B must differ' >&2; exit 2; }
_work=$(mktemp -d "${TMPDIR:-/tmp}/isolation-probe.XXXXXX") || exit 2
trap 'rm -rf "$_work"' EXIT
DENOMINATOR="$_work/denominator.json"
node "$SCRIPT_DIR/check-isolation-denominator.mjs" --emit "$DENOMINATOR" || exit 2
# The catalog enumerates physical tables. Also check the history view with the same tenant A event.
jq '.tables | map(if .table == "record_changes_store" then ., (. + {table:"record_changes", b_read:"own-org-only"}) else . end)' "$DENOMINATOR" > "$_work/tables" || exit 2
TABLES_JSON="$_work/tables"
BODY="$_work/body"
for file in checks leaks errors skips inserts deletes; do : > "$_work/$file"; done
hdr_b=(-H "apikey: $ANON" -H "Authorization: Bearer $JWT_B" -H "Content-Type: application/json")
hdr_anon=(-H "apikey: $ANON" -H "Authorization: Bearer $ANON")
hdr_service=(-H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE")
say(){ printf '%s\n' "$*"; }
flag(){ printf '%s\n' "$*" >> "$_work/leaks"; say "  ⛔ LEAK  $*" >&2; }
probe_error(){ printf '%s\n' "$*" >> "$_work/errors"; say "  ❌ PROBE-ERROR  $*" >&2; }
skip(){ printf '%s\n' "$*" >> "$_work/skips"; say "  ⚠ SKIPPED  $*" >&2; }
check(){ printf 'x\n' >> "$_work/checks"; }
req(){
  local code
  : > "$BODY"
  # A dropped connection proves nothing about access: try again before it counts as a probe error.
  for _ in 1 2 3; do
    code=$(curl -sS --max-time 60 -o "$BODY" -w '%{http_code}' "$@" 2>/dev/null) && break
    : > "$BODY"; code=000; sleep 1
  done
  printf '%s' "$code"
}
# Authenticate B before accepting any denial; the service read independently establishes its scope.
code=$(req "${hdr_b[@]}" "$BASE/auth/v1/user")
[ "$code" = 200 ] && uid=$(jq -er '.id | select(type=="string" and test("^[0-9a-fA-F-]{36}$"))' "$BODY") || { echo 'isolation-probe: JWT_B is not a valid authenticated token' >&2; exit 4; }
code=$(req "${hdr_service[@]}" "$BASE/rest/v1/profiles?select=org_id,status&id=eq.$uid&limit=1")
[ "$code" = 200 ] && jq -e --arg org "$B_ORG" 'type=="array" and length==1 and .[0].org_id==$org and .[0].status=="active"' "$BODY" >/dev/null 2>&1 || { echo 'isolation-probe: JWT_B profile must be active in B org' >&2; exit 4; }
code=$(req "${hdr_service[@]}" "$BASE/rest/v1/platform_operators?select=user_id&user_id=eq.$uid&limit=1")
[ "$code" = 200 ] && jq -e 'type=="array" and length==0' "$BODY" >/dev/null 2>&1 || { echo 'isolation-probe: JWT_B must be a verified non-operator' >&2; exit 4; }
# Write mode only fires at an organisation that is marked as a test organisation: read it, never take the flag on trust.
if [ "${PROBE_A_DISPOSABLE:-0}" = 1 ]; then
  code=$(req "${hdr_service[@]}" "$BASE/rest/v1/organizations?select=lifecycle_state&id=eq.$A_ORG&limit=1")
  [ "$code" = 200 ] && jq -e 'type=="array" and length==1 and .[0].lifecycle_state=="test"' "$BODY" >/dev/null 2>&1 || { echo 'isolation-probe: write mode needs tenant A to be a test organisation (lifecycle_state = test)' >&2; exit 4; }
fi
# Verify every supplied target before by-id RPCs can treat source-declared masking as denial.
A_MEMBER_EMAIL=''
while IFS=$'\t' read -r table pk id; do
  [ -n "$table" ] || continue
  [ "$table" != org_plans ] || { echo "skip org_plans (#1838)" >&2; continue; }
  select_columns=org_id; [ "$table" != profiles ] || select_columns=org_id,email
  code=$(req "${hdr_service[@]}" "$BASE/rest/v1/$table?select=$select_columns&$pk=eq.$id&limit=1")
  # Some tables refuse the server role too. Their row cannot be read back here, and the by-id checks still run on it.
  if [ "$code" = 403 ] && jq -e '.code=="42501"' "$BODY" >/dev/null 2>&1; then echo "  unread target: $table refuses the server role" >&2; continue; fi
  [ "$code" = 200 ] && jq -e --arg org "$A_ORG" 'type=="array" and length==1 and .[0].org_id==$org' "$BODY" >/dev/null 2>&1 || { echo "isolation-probe: A_ROWS_JSON target not verified as belonging to A: $table code=$code body=$(head -c 160 "$BODY")" >&2; exit 4; }
  [ "$table" != profiles ] || A_MEMBER_EMAIL=$(jq -r '.[0].email // ""' "$BODY")
done < <(jq -r '.[] | [.table,.pk,.id] | @tsv' "$A_ROWS_JSON")
[ "${ISOLATION_VALIDATE_ONLY:-0}" != 1 ] || exit 0

# B's HTTP 401 is always an error, even if an error body claims permission denial.
# Anonymous table reads may be 401/403 after client SELECT grants are revoked.
table_read(){
  local name=$1 code=$2 expectation=$3 key=${4:-org_id} principal=${5:-B}
  check
  if [ "$code" = 403 ] || { [ "$principal" = anon ] && [ "$code" = 401 ]; }; then
    if [ "$expectation" = none ]; then say "  EXPECTED-DENIAL  $name HTTP $code"; return; fi
  fi
  [ "$code" = 200 ] && jq -e 'type=="array" and all(.[]; type=="object")' "$BODY" >/dev/null 2>&1 || { probe_error "$name HTTP $code expected JSON array"; return; }
  case "$expectation" in
    none) jq -e 'length==0' "$BODY" >/dev/null || { flag "$name returned rows"; return; } ;;
    own-org-only) jq -e --arg org "$B_ORG" --arg key "$key" 'all(.[]; .[$key]==$org)' "$BODY" >/dev/null || { flag "$name returned foreign rows"; return; } ;;
    parent-org-only) jq -e --arg org "$B_ORG" 'all(.[]; .acceptance.org_id==$org)' "$BODY" >/dev/null || { flag "$name returned foreign-parent rows"; return; } ;;
    global-readable) ;;
    *) probe_error "$name unknown expectation"; return ;;
  esac
  say "  PASS  $name ($expectation)"
}
table_update(){
  local name=$1 code=$2
  check
  if [ "$code" = 403 ] && jq -e '.code=="42501"' "$BODY" >/dev/null 2>&1; then say "  EXPECTED-DENIAL  $name"; return; fi
  [ "$code" = 200 ] && jq -e 'type=="array"' "$BODY" >/dev/null 2>&1 || { probe_error "$name HTTP $code unknown write outcome"; return; }
  jq -e 'length==0' "$BODY" >/dev/null || { flag "$name accepted write"; return; }
  say "  EXPECTED-DENIAL  $name"
}
# An insert is refused only by a permission answer. A foreign key, a not-null or another constraint is tested after the
# access rule, so an answer from one of those means that the rule let the row through.
table_insert(){
  local table=$1 code=$2 name="table $1 insert"
  check; printf 'x\n' >> "$_work/inserts"
  if [ "$code" = 403 ] && jq -e '.code=="42501"' "$BODY" >/dev/null 2>&1; then say "  EXPECTED-DENIAL  $name"; return; fi
  case "$code" in 2??) flag "$name accepted write"; return ;; esac
  if jq -e '(.code|type)=="string" and (.code|startswith("23")) and ((.message // "")|test("violates .*constraint"))' "$BODY" >/dev/null 2>&1; then flag "$name passed the access rule"; return; fi
  # These two tables look up a parent as the caller before the access rule runs. Tenant A's parent is invisible to B, so
  # the lookup refuses every row. Any other answer from them is still an error.
  case "$table" in
    project_documents) jq -e '.code=="23514" and .details=="category-unavailable"' "$BODY" >/dev/null 2>&1 && { say "  EXPECTED-DENIAL  $name"; return; } ;;
    work_orders) jq -e '.code=="23514" and ((.message // "")|contains("<project not found>"))' "$BODY" >/dev/null 2>&1 && { say "  EXPECTED-DENIAL  $name"; return; } ;;
  esac
  probe_error "$name HTTP $code SQLSTATE $(jq -r '.code // ""' "$BODY" 2>/dev/null) unknown insert outcome"
}
# The row that B tries to put in tenant A: the company alone, so that the access rule answers before any constraint.
# A table whose trigger first looks for a parent gets a real parent of tenant A. Prints nothing when that parent is missing.
insert_body(){
  local table=$1 parent='' key='' id
  case "$table" in
    agent_automations) jq -nc --arg org "$A_ORG" --arg owner "$uid" '{org_id:$org,owner_id:$owner}'; return ;;
    company_tax_numbers) parent=companies key=company_id ;;
    incident_files) parent=incident_reports key=incident_id ;;
    incident_reports) parent=incident_types key=type_id ;;
    quantity_change_request_files) parent=quantity_change_requests key=request_id ;;
    task_proofs) parent=tasks key=task_id ;;
    third_party_inspection_files) parent=third_party_inspections key=inspection_id ;;
    timesheet_entries) parent=timesheets key=timesheet_id ;;
    *) jq -nc --arg org "$A_ORG" '{org_id:$org}'; return ;;
  esac
  id=$(jq -r --arg t "$parent" '.[]|select(.table==$t)|.id' "$A_ROWS_JSON")
  [ -n "$id" ] || return 0
  if [ "$table" = timesheet_entries ]; then
    # The entry date must fall in the week of the timesheet.
    [ "$(req "${hdr_service[@]}" "$BASE/rest/v1/timesheets?select=week_start_date&id=eq.$id")" = 200 ] || return 0
    jq -ce --arg org "$A_ORG" --arg id "$id" '.[0].week_start_date | strings | {org_id:$org,timesheet_id:$id,entry_date:.}' "$BODY" 2>/dev/null
    return 0
  fi
  jq -nc --arg org "$A_ORG" --arg key "$key" --arg id "$id" '{org_id:$org,($key):$id}'
}
table_delete(){
  local name="table $1 delete" code=$2 by_id=$3
  if [ "$code" = 200 ] && [ "$by_id" != applicable ] && jq -e '.==[]' "$BODY" >/dev/null 2>&1; then
    # "Nothing deleted" proves something only when tenant A holds a row to delete.
    [ "$(req "${hdr_service[@]}" "$BASE/rest/v1/$1?select=org_id&org_id=eq.$A_ORG&limit=1")" = 200 ] \
      && jq -e --arg org "$A_ORG" 'type=="array" and length==1 and .[0].org_id==$org' "$BODY" >/dev/null 2>&1 \
      || { skip "$1 delete — tenant A holds no row"; return; }
    printf '[]' > "$BODY"
  fi
  check; printf 'x\n' >> "$_work/deletes"
  if [ "$code" = 403 ] && jq -e '.code=="42501"' "$BODY" >/dev/null 2>&1; then say "  EXPECTED-DENIAL  $name"; return; fi
  [ "$code" = 200 ] && jq -e 'type=="array"' "$BODY" >/dev/null 2>&1 || { probe_error "$name HTTP $code unknown delete outcome"; return; }
  jq -e 'length==0' "$BODY" >/dev/null || { flag "$name removed rows"; return; }
  say "  EXPECTED-DENIAL  $name"
}
# Every organisation-scoped table: one insert into tenant A and one delete of tenant A's rows. The history view is not a table.
probe_inserts_and_deletes(){
  local job=$1 jobs=$2 t pk by_id kind body target aid code
  BODY="$_work/body.$job"
  while IFS=$'\t' read -r t pk by_id; do
    if [ "${PROBE_A_DISPOSABLE:-0}" != 1 ]; then
      for kind in insert delete; do
        if [ "${PAIRED_READ_WRITE:-0}" = 1 ]; then say "  N/A  $t $kind — paired write run"; else skip "$t $kind — needs disposable tenant A"; fi
      done
      continue
    fi
    body=$(insert_body "$t")
    if [ -n "$body" ]; then
      # Ask for no row back: reading the new row would apply the read rule too, and could hide a missing insert rule.
      code=$(req -X POST "${hdr_b[@]}" -H 'Prefer: return=minimal' "$BASE/rest/v1/$t" -d "$body")
      table_insert "$t" "$code"
    else skip "$t insert — needs a parent record of tenant A"; fi
    if [ "$by_id" = applicable ]; then
      aid=$(jq -r --arg t "$t" '.[]|select(.table==$t)|.id' "$A_ROWS_JSON")
      if [ -z "$aid" ]; then skip "$t delete"; continue; fi
      target="$pk=eq.$aid"
    else target="org_id=eq.$A_ORG"; fi
    code=$(req -X DELETE "${hdr_b[@]}" -H 'Prefer: return=representation' "$BASE/rest/v1/$t?$target&select=$pk")
    table_delete "$t" "$code" "$by_id"
  done < <(jq -r '.[] | select(.has_org and .table != "record_changes") | [.table,.pk,.by_id] | @tsv' "$TABLES_JSON" | awk -v j="$job" -v n="$jobs" 'NR % n == j')
}
# The table checks do not depend on each other. PROBE_JOBS runs them side by side, each with its own answer file.
probe_tables(){
  local job=$1 jobs=$2 patch t has_org pk columns expectation by_id select_columns org_key source_table aid code
  BODY="$_work/body.$job"
  while IFS=$'\t' read -r t has_org pk columns expectation by_id; do
    select_columns=$columns
    [ "$t" != work_order_acceptance_lines ] || select_columns='acceptance_id,acceptance:work_order_acceptances(org_id)'
    [ "$t" != subcontract_acceptance_lines ] || select_columns='acceptance_id,acceptance:subcontract_acceptances(org_id)'
    code=$(req "${hdr_b[@]}" "$BASE/rest/v1/$t?select=$select_columns&limit=3")
    org_key=org_id; [ "$has_org" = true ] || org_key=$pk
    table_read "table $t blind read" "$code" "$expectation" "$org_key"
    if [ "$by_id" != applicable ]; then say "  N/A  $t by-id read/update — $by_id"; continue; fi
    source_table=$t
    [ "$t" != record_changes ] || source_table=record_changes_store
    aid=$(jq -r --arg t "$source_table" '.[]|select(.table==$t)|.id' "$A_ROWS_JSON")
    if [ -z "$aid" ]; then skip "$t by-id read"; skip "$t update"; continue; fi
    code=$(req "${hdr_b[@]}" "$BASE/rest/v1/$t?$pk=eq.$aid&select=$columns")
    # Granted tenant tables deny by returning []; none also permits a denied SELECT grant.
    table_read "table $t by-id read" "$code" none
    if [ "${PROBE_A_DISPOSABLE:-0}" != 1 ]; then
      if [ "${PAIRED_READ_WRITE:-0}" = 1 ]; then say "  N/A  $t update — paired write run"; else skip "$t update — needs disposable tenant A"; fi
      continue
    fi
    # The database never lets a number key be written, not even by its owner, so those two tables try org_id instead.
    patch="{\"$pk\":\"$aid\"}"; [[ ! $aid =~ ^[0-9]+$ ]] || patch="{\"org_id\":\"$A_ORG\"}"
    code=$(req -X PATCH "${hdr_b[@]}" -H 'Prefer: return=representation' "$BASE/rest/v1/$t?$pk=eq.$aid" -d "$patch")
    table_update "table $t update" "$code"
  done < <(jq -r '.[] | [.table,.has_org,.pk,.columns,.b_read,.by_id] | @tsv' "$TABLES_JSON" | awk -v j="$job" -v n="$jobs" 'NR % n == j')
  while IFS=$'\t' read -r t columns; do
    code=$(req "${hdr_anon[@]}" "$BASE/rest/v1/$t?select=$columns&limit=1")
    table_read "anon table $t read" "$code" none org_id anon
  done < <(jq -r '.[] | [.table,.columns] | @tsv' "$TABLES_JSON" | awk -v j="$job" -v n="$jobs" 'NR % n == j')
}
if [ "${RPC_ONLY:-0}" != 1 ]; then
  jobs=${PROBE_JOBS:-1}
  [[ $jobs =~ ^[1-8]$ ]] || { echo 'isolation-probe: PROBE_JOBS must be 1 to 8' >&2; exit 2; }
  pids=()
  for ((job = 0; job < jobs; job++)); do probe_tables "$job" "$jobs" & pids+=($!); done
  for pid in "${pids[@]}"; do wait "$pid" || probe_error "a table check group stopped early"; done
  pids=()
  for ((job = 0; job < jobs; job++)); do probe_inserts_and_deletes "$job" "$jobs" & pids+=($!); done
  for pid in "${pids[@]}"; do wait "$pid" || probe_error "an insert and delete check group stopped early"; done
fi

rpc(){
  local fn=$1 payload=$2 spec code sqlstate shape rpc_class
  spec=$(jq -ce --arg fn "$fn" '.rpcs[]|select(.name==$fn)' "$DENOMINATOR") || { probe_error "rpc $fn missing expectation"; return; }
  rpc_class=$(jq -r '.class' <<< "$spec")
  if [ "$rpc_class" = write ] && [ "${PROBE_A_DISPOSABLE:-0}" != 1 ]; then skip "$fn — needs disposable tenant A"; return; fi
  code=$(req -X POST "${hdr_b[@]}" "$BASE/rest/v1/rpc/$fn" -d "$payload")
  check
  say "  rpc $fn → $code" >&2
  if [ "$code" = 401 ]; then probe_error "rpc $fn HTTP 401"; return; fi
  sqlstate=$(jq -r '.code // .sqlstate // ""' "$BODY" 2>/dev/null) || sqlstate=''
  if jq -e --arg code "$code" --arg state "$sqlstate" '.expect_denial | any(.[]; (.http|tostring)==$code and .sqlstate==$state)' <<< "$spec" >/dev/null; then
    say "  EXPECTED-DENIAL  rpc $fn" >&2; return
  fi
  case "$code" in
    200|201)
      jq -e 'true' "$BODY" >/dev/null 2>&1 || { probe_error "rpc $fn invalid JSON"; return; }
      shape=$(jq -r '.shape // ""' <<< "$spec")
      if [ -n "$shape" ] && [ "$code" != 200 ]; then probe_error "rpc $fn unexpected shape HTTP $code"; return; fi
      if [ "$rpc_class" = read ]; then
        if [ "$shape" = must-deny ]; then flag "rpc $fn unexpectedly returned cross-tenant read data"; return; fi
        if [ "$shape" = own-org-no-foreign-ids ]; then
          # Own-org read: B legitimately gets a body, but it must hold no id or org id of tenant A.
          # Ids are stringified before containment so integer pks (stock_ledger.seq, #2636) compare
          # by their decimal form; uuid ids are unchanged.
          jq -e --arg a_org "$A_ORG" --slurpfile rows "$A_ROWS_JSON" 'tojson as $t | ($rows[0] | map(.id | tostring)) + [$a_org] | all(.[]; . as $id | ($t | contains($id)) | not)' "$BODY" >/dev/null || { flag "rpc $fn returned other-tenant ids"; return; }
          say "  PASS  rpc $fn (own-org read, no other-tenant ids)" >&2; return
        fi
        if [ "$shape" = null ]; then
          jq -e '.==null' "$BODY" >/dev/null && { say "  EXPECTED-DENIAL  rpc $fn (invisible tenant snapshot)" >&2; return; }
          flag "rpc $fn returned a cross-tenant snapshot"; return
        fi
        jq -e 'type=="boolean"' "$BODY" >/dev/null || { probe_error "rpc $fn expected boolean"; return; }
        say "  PASS  rpc $fn (own-org boolean read)" >&2
        return
      fi
      if [ "$shape" = empty-array ]; then
        jq -e 'type=="array"' "$BODY" >/dev/null || { probe_error "rpc $fn expected empty array"; return; }
        jq -e 'length==0' "$BODY" >/dev/null && { say "  EXPECTED-DENIAL  rpc $fn" >&2; return; }
      elif [ "$shape" = false ]; then
        jq -e 'type=="boolean"' "$BODY" >/dev/null || { probe_error "rpc $fn expected false"; return; }
        jq -e '.==false' "$BODY" >/dev/null && { say "  EXPECTED-DENIAL  rpc $fn" >&2; return; }
      fi
      if [ "$rpc_class" = inert ] && jq -e '.==null or .==false or (type=="array" and length==0)' "$BODY" >/dev/null; then
        probe_error "rpc $fn unexpected empty success"; return
      fi
      flag "rpc $fn returned data or accepted write" ;;
    204)
      if [ "$(jq -r '.class' <<< "$spec")" = write ]; then flag "rpc $fn accepted write"; else probe_error "rpc $fn HTTP 204"; fi ;;
    *) probe_error "rpc $fn unexpected HTTP $code SQLSTATE $sqlstate" ;;
  esac
}
A_PROFILE=$(jq -r '.[]|select(.table=="profiles")|.id' "$A_ROWS_JSON")
A_PROC=$(jq -r '.[]|select(.table=="procurements")|.id' "$A_ROWS_JSON")
c=$(rpc org_reads_erp_ledger "{}")
c=$(rpc org_credit_balance "{\"p_org_id\":\"$A_ORG\"}")
c=$(rpc operator_usage_summary "{\"p_org_id\":\"$A_ORG\"}")
c=$(rpc operator_agent_run_stats "{\"p_org_id\":\"$A_ORG\"}")
c=$(rpc operator_list_orgs "{}")
c=$(rpc org_has_member_email "$(jq -nc --arg org "$A_ORG" --arg email "$A_MEMBER_EMAIL" '{p_org_id:$org,p_email:$email}')")
c=$(rpc get_process_gates "{\"p_org\":\"$A_ORG\"}")
c=$(rpc actor_authorization_state "{\"p_org_id\":\"$A_ORG\",\"p_user_id\":\"$A_PROFILE\"}")
c=$(rpc admin_set_user_status "{\"p_profile_id\":\"$A_PROFILE\",\"p_status\":\"active\",\"p_org_id\":\"$A_ORG\"}")
c=$(rpc operator_toggle_feature "{\"p_org_id\":\"$A_ORG\",\"p_key\":\"probe\",\"p_enabled\":false}")
c=$(rpc operator_grant_credits "{\"p_org_id\":\"$A_ORG\",\"p_amount\":0,\"p_note\":\"probe\"}")
c=$(rpc reserve_credits "{\"p_org_id\":\"$A_ORG\",\"p_amount\":0.01,\"p_run_id\":\"b0000000-0000-4000-8000-0000000000aa\"}")
c=$(rpc claim_erp_sweep_lock "{\"p_org_id\":\"$A_ORG\",\"p_holder\":\"b0000000-0000-4000-8000-0000000000ab\",\"p_ttl\":\"15 minutes\"}")
c=$(rpc mark_erp_statement_report_refresh_attempt "{\"p_org_id\":\"$A_ORG\",\"p_holder\":\"b0000000-0000-4000-8000-0000000000ab\",\"p_binding\":{}}")
c=$(rpc release_erp_sweep_lock "{\"p_org_id\":\"$A_ORG\",\"p_holder\":\"b0000000-0000-4000-8000-0000000000ab\"}")
c=$(rpc claim_ops_job_lease "{\"p_job\":\"probe\",\"p_holder\":\"b0000000-0000-4000-8000-0000000000ab\",\"p_ttl\":\"1 minute\"}")
c=$(rpc release_ops_job_lease "{\"p_job\":\"probe\",\"p_holder\":\"b0000000-0000-4000-8000-0000000000ab\"}")
c=$(rpc replace_erp_account_chart "{\"p_org_id\":\"$A_ORG\",\"p_company\":\"Probe\",\"p_rows\":[]}")
c=$(rpc finish_erp_gl_replay "{\"p_org_id\":\"$A_ORG\",\"p_company\":\"Probe\",\"p_replay_id\":\"b0000000-0000-4000-8000-0000000000ac\",\"p_watermark\":\"0\"}")
c=$(rpc replace_erp_gl_voucher_rows "{\"p_org_id\":\"$A_ORG\",\"p_company\":\"Probe\",\"p_voucher_type\":\"Journal Entry\",\"p_voucher_no\":\"Probe\",\"p_rows\":[],\"p_current_names\":[\"Probe\"]}")
c=$(rpc replace_erp_ple_voucher_rows "{\"p_org_id\":\"$A_ORG\",\"p_company\":\"Probe\",\"p_voucher_type\":\"Journal Entry\",\"p_voucher_no\":\"Probe\",\"p_rows\":[],\"p_current_names\":[\"Probe\"]}")
c=$(rpc erp_ledger_voucher_replace_check "{\"p_org_id\":\"$A_ORG\",\"p_company\":\"Probe\",\"p_voucher_type\":\"Journal Entry\",\"p_voucher_no\":\"Probe\",\"p_rows\":[],\"p_current_names\":[\"Probe\"]}")
c=$(rpc finish_erp_ple_voucher_backfill "{\"p_org_id\":\"$A_ORG\",\"p_company\":\"Probe\"}")
c=$(rpc mark_erp_statement_replay_for_missing_accounts "{\"p_org_id\":\"$A_ORG\",\"p_company\":\"Probe\"}")
c=$(rpc create_vault_secret_for_org "{\"p_org_id\":\"$A_ORG\",\"p_external_tier\":\"clickup\",\"p_secret_value\":\"probe\",\"p_secret_name\":\"probe_b_forgery\",\"p_actor_id\":\"$A_PROFILE\"}")
c=$(rpc m365_disconnect_cascade "{\"p_org_id\":\"$A_ORG\",\"p_user_id\":\"$A_PROFILE\",\"p_reason\":\"probe\"}")
c=$(rpc audit_m365_event "{\"p_action\":\"m365.probe\",\"p_org_id\":\"$A_ORG\",\"p_actor_id\":\"$A_PROFILE\",\"p_entity_id\":\"$A_PROFILE\",\"p_detail\":{\"probe\":\"#490 forgery test\"}}")
if [ -n "$A_PROC" ] && [ "$A_PROC" != null ]; then
  c=$(rpc capture_vendor_invoice "{\"p_procurement_id\":\"$A_PROC\",\"p_status\":\"Received\",\"p_invoice_date\":\"2026-09-08\",\"p_reference_number\":\"PROBE-B\",\"p_amount\":1,\"p_notes\":\"#490 probe\",\"p_tax_treatment\":\"exclusive\",\"p_tax_amount\":0,\"p_tax_rate\":0,\"p_tax_template\":null}")
else skip "capture_vendor_invoice (procurements)"; fi
if [ -n "$A_PROC" ] && [ "$A_PROC" != null ]; then
  c=$(rpc create_procurement_invoice "{\"p_procurement_id\":\"$A_PROC\",\"p_status\":\"Received\",\"p_invoice_date\":\"2026-09-08\",\"p_amount\":1,\"p_tax_treatment\":\"exclusive\",\"p_tax_amount\":0,\"p_withheld_amount\":0}")
else skip "create_procurement_invoice (procurements)"; fi
if [ -n "$A_PROC" ] && [ "$A_PROC" != null ]; then
  c=$(rpc approve_procurement_amount "{\"p_procurement_id\":\"$A_PROC\",\"p_amount\":1}")
  c=$(rpc procurement_payment_within_ceiling "{\"p_procurement_id\":\"$A_PROC\"}")
else
  skip "approve_procurement_amount (procurements)"
  skip "procurement_payment_within_ceiling (procurements)"
fi
A_BINDING=$(jq -r '.[]|select(.table=="external_org_bindings")|.id' "$A_ROWS_JSON")
if [ -n "$A_BINDING" ] && [ "$A_BINDING" != null ]; then
  c=$(rpc record_capture_feed_start "{\"p_org_id\":\"$A_ORG\",\"p_binding_id\":\"$A_BINDING\",\"p_kind\":\"purchases\",\"p_started_at\":\"2026-01-01T00:00:00Z\",\"p_run_id\":\"b0000000-0000-4000-8000-0000000000aa\"}")
  c=$(rpc record_capture_feed_completion "{\"p_org_id\":\"$A_ORG\",\"p_binding_id\":\"$A_BINDING\",\"p_kind\":\"purchases\",\"p_started_at\":\"2026-01-01T00:00:00Z\",\"p_run_id\":\"b0000000-0000-4000-8000-0000000000aa\"}")
else
  skip "record_capture_feed_start (external_org_bindings)"
  skip "record_capture_feed_completion (external_org_bindings)"
fi
c=$(rpc purchase_capture_ledger_page '{}')
c=$(rpc purchase_capture_feed_health '{}')
c=$(rpc purchase_capture_assignment_report '{}')
# A dry-run placement is a read: tenant B's own-org answer may name only the ids it sent.
c=$(rpc assign_capture_invoices '{"p_rows":[{"request_id":"b0000000-0000-4000-8000-0000000000b1","source_id":"b0000000-0000-4000-8000-0000000000b2","decision":"set_aside"}],"p_expected_revision":"probe","p_dry_run":true}')
c=$(rpc capture_assignment_claim "{\"p_org\":\"$A_ORG\",\"p_binding\":\"b0000000-0000-4000-8000-0000000000ab\",\"p_actor\":\"$A_PROFILE\",\"p_row\":{},\"p_revision\":\"probe\",\"p_dry_run\":true}")
c=$(rpc capture_assignment_family "{\"p_org\":\"$A_ORG\",\"p_binding\":\"b0000000-0000-4000-8000-0000000000ab\",\"p_actor\":\"$A_PROFILE\",\"p_row\":{},\"p_revision\":\"probe\",\"p_dry_run\":true,\"p_batch\":null}")
A_PROJECT=$(jq -r '.[]|select(.table=="projects")|.id' "$A_ROWS_JSON")
if [ -n "$A_PROJECT" ] && [ "$A_PROJECT" != null ]; then
  c=$(rpc capture_history_apply "{\"p_actor_id\":\"$A_PROFILE\",\"p_project_id\":\"$A_PROJECT\",\"p_request_id\":\"b0000000-0000-4000-8000-0000000000aa\",\"p_revision\":\"probe\",\"p_source_ids\":[],\"p_precision\":{},\"p_dry_run\":true}")
  c=$(rpc capture_history_apply_internal "{\"p_actor_id\":\"$A_PROFILE\",\"p_project_id\":\"$A_PROJECT\",\"p_request_id\":\"b0000000-0000-4000-8000-0000000000aa\",\"p_revision\":\"probe\",\"p_source_ids\":[],\"p_precision\":{},\"p_dry_run\":true,\"p_skip_revision\":false}")
  c=$(rpc capture_source_evidence "{\"p_org\":\"$A_ORG\",\"p_binding\":\"b0000000-0000-4000-8000-0000000000ab\",\"p_source_ids\":[]}")
  c=$(rpc capture_history_batch "{\"p_actor_id\":\"$A_PROFILE\",\"p_project_id\":\"$A_PROJECT\",\"p_request_id\":\"b0000000-0000-4000-8000-0000000000aa\",\"p_revision\":\"probe\",\"p_precision\":{},\"p_groups\":[]}")
  c=$(rpc capture_history_batch_result "{\"p_actor_id\":\"$A_PROFILE\",\"p_project_id\":\"$A_PROJECT\",\"p_request_id\":\"b0000000-0000-4000-8000-0000000000aa\",\"p_revision\":\"probe\"}")
  c=$(rpc purchase_capture_source_page "{\"p_project_id\":\"$A_PROJECT\"}")
  A_TM_CLAIM=$(jq -r '.[]|select(.table=="tm_claims")|.id' "$A_ROWS_JSON")
  rate_key=b0000000-0000-4000-8000-0000000000ac
  c=$(rpc save_contract_rate_line "$(jq -nc --arg project "$A_PROJECT" '{p_line:{project_id:$project,line_key:"b0000000-0000-4000-8000-0000000000ac",kind:"labour",label:"Isolation probe",unit:"hour",rate:1,currency:"IDR",effective_from:"2026-01-01"}}')")
  c=$(rpc end_contract_rate_line "{\"p_project\":\"$A_PROJECT\",\"p_line_key\":\"$rate_key\",\"p_effective_to\":\"2026-01-01\",\"p_expected_version\":1}")
  c=$(rpc end_contract_rate_assignee "{\"p_project\":\"$A_PROJECT\",\"p_assignee\":\"$A_PROFILE\",\"p_effective_to\":\"2026-01-01\"}")
  c=$(rpc set_contract_rate_assignee "{\"p_project\":\"$A_PROJECT\",\"p_line_key\":\"$rate_key\",\"p_user\":\"$A_PROFILE\",\"p_from\":\"2026-01-01\",\"p_to\":\"2026-01-01\"}")
  c=$(rpc assemble_tm_claim "{\"p_project\":\"$A_PROJECT\",\"p_from\":\"2026-01-01\",\"p_to\":\"2026-01-31\"}")
  if [ -n "$A_TM_CLAIM" ] && [ "$A_TM_CLAIM" != null ]; then
    c=$(rpc list_tm_claim_source_details "{\"p_claim\":\"$A_TM_CLAIM\"}")
  else skip "list_tm_claim_source_details (tm_claims)"; fi
  c=$(rpc deselect_tm_source "{\"p_claim\":\"b0000000-0000-4000-8000-0000000000ad\",\"p_source\":\"b0000000-0000-4000-8000-0000000000ae\"}")
  c=$(rpc prepare_tm_signoff "{\"p_claim\":\"b0000000-0000-4000-8000-0000000000ad\",\"p_document\":\"b0000000-0000-4000-8000-0000000000af\",\"p_note\":\"probe\"}")
  c=$(rpc withdraw_tm_signoff "{\"p_claim\":\"b0000000-0000-4000-8000-0000000000ad\"}")
  c=$(rpc confirm_tm_signoff "{\"p_claim\":\"b0000000-0000-4000-8000-0000000000ad\"}")
  c=$(rpc create_native_tm_invoice "{\"p_claim\":\"b0000000-0000-4000-8000-0000000000ad\"}")
  c=$(rpc create_native_progress_claim_invoice "{\"p_claim\":\"b0000000-0000-4000-8000-0000000000ad\"}")
  c=$(rpc get_financial_statement_catalogue "$(jq -nc --arg project "$A_PROJECT" '{p_project_id:$project}')")
  c=$(rpc get_financial_statement "$(jq -nc --arg project "$A_PROJECT" '{p_period_kind:"month",p_period_start:"2026-09-01",p_statement:"profit_and_loss",p_project_id:$project,p_view_kind:"project_totals",p_unassigned:false}')")
else
  skip "purchase_capture_source_page (projects)"
  skip "capture_history_apply (projects)"
  skip "capture_history_apply_internal (projects)"
  skip "capture_source_evidence (projects)"
  skip "capture_history_batch (projects)"
  skip "capture_history_batch_result (projects)"
  skip "get_financial_statement_catalogue (projects)"
  skip "get_financial_statement (projects)"
fi
c=$(rpc get_finance_hub_figures "{}")
A_COMPANY=$(jq -r '.[]|select(.table=="companies")|.id' "$A_ROWS_JSON")
A_SI=$(jq -r '.[]|select(.table=="sales_invoices")|.id' "$A_ROWS_JSON")
if [ -n "$A_PROJECT" ] && [ "$A_PROJECT" != null ]; then
  c=$(rpc set_project_billing_terms "{\"p_project\":\"$A_PROJECT\",\"p_stages\":[],\"p_day\":null,\"p_warn_days\":5,\"p_pct\":0}")
else skip "set_project_billing_terms (projects)"; fi
if [ -n "$A_PROJECT" ] && [ "$A_PROJECT" != null ]; then
  c=$(rpc get_projects_money_collection "{\"p_project_ids\":[\"$A_PROJECT\"]}")
else skip "get_projects_money_collection (projects)"; fi
if [ -n "$A_SI" ] && [ "$A_SI" != null ] && [ -n "$A_PROJECT" ] && [ "$A_PROJECT" != null ]; then
  c=$(rpc assign_sales_invoice_project "{\"p_si_id\":\"$A_SI\",\"p_project_id\":\"$A_PROJECT\"}")
else
  skip "assign_sales_invoice_project (sales_invoices/projects)"
fi
if [ -n "$A_SI" ] && [ "$A_SI" != null ]; then
  c=$(rpc set_sales_invoice_billing_kind "{\"p_si_id\":\"$A_SI\",\"p_billing_kind\":\"other\"}")
  c=$(rpc update_odoo_sales_invoice_draft "{\"p_org_id\":\"$A_ORG\",\"p_si_id\":\"$A_SI\",\"p_actor_id\":\"$A_PROFILE\",\"p_update_native_lines\":false,\"p_native_lines\":null,\"p_amount\":null,\"p_update_reference_number\":true,\"p_reference_number\":\"probe\"}")
else
  skip "set_sales_invoice_billing_kind (sales_invoices)"
  skip "update_odoo_sales_invoice_draft (sales_invoices)"
fi
A_PI=$(jq -r '.[]|select(.table=="procurement_invoices")|.id' "$A_ROWS_JSON")
A_CLAIM=$(jq -r '.[]|select(.table=="expense_claims")|.id' "$A_ROWS_JSON")
A_BUDGET=$(jq -r '.[]|select(.table=="budget_versions")|.id' "$A_ROWS_JSON")
A_SLIP=$(jq -r '.[]|select(.table=="vendor_withholding_slips")|.id' "$A_ROWS_JSON")
A_VENDOR_BILL=$(jq -r '.[]|select(.table=="procurement_invoices")|.id' "$A_ROWS_JSON")
A_PO=$(jq -r '.[]|select(.table=="purchase_orders")|.id' "$A_ROWS_JSON")
A_SCA=$(jq -r '.[]|select(.table=="subcontract_acceptances")|.id' "$A_ROWS_JSON")
A_WO=$(jq -r '.[]|select(.table=="work_orders")|.id' "$A_ROWS_JSON")
A_ACCEPTANCE=$(jq -r '.[]|select(.table=="work_order_acceptances")|.id' "$A_ROWS_JSON")
A_ACCEPTANCE_WORK_ORDER=$(jq -r '.[]|select(.table=="work_order_acceptances")|.work_order_id // empty' "$A_ROWS_JSON")
A_ACCEPTANCE_LINES=$(jq -c '.[]|select(.table=="work_order_acceptances")|.lines // empty' "$A_ROWS_JSON")
for id in A_PROJECT A_COMPANY; do value=${!id}; [ -n "$value" ] && [ "$value" != null ] || skip "create_native_sales_invoice ($id)"; done
if [ -n "$A_PROJECT" ] && [ "$A_PROJECT" != null ]; then
  c=$(rpc create_progress_claim "{\"p_project_id\":\"$A_PROJECT\",\"p_kind\":\"down_payment\",\"p_work_order_id\":null,\"p_lines\":null,\"p_down_payment_amount\":1,\"p_recovery_pct\":1,\"p_recover_remaining\":false}")
else skip "create_progress_claim (projects)"; fi
if [ -n "$A_PO" ] && [ "$A_PO" != null ]; then
  c=$(rpc set_subcontract_po_lines "{\"p_po_id\":\"$A_PO\",\"p_lines\":[{\"boq_item_id\":\"$A_PO\",\"quantity\":1,\"rate\":1,\"unit\":\"ls\"}]}")
  c=$(rpc issue_subcontract_po_lines "{\"p_po_id\":\"$A_PO\"}")
else skip "set_subcontract_po_lines (purchase_orders)"; skip "issue_subcontract_po_lines (purchase_orders)"; fi
if [ -n "$A_PO" ] && [ "$A_PO" != null ]; then
  c=$(rpc prepare_subcontract_acceptance "{\"p_po_id\":\"$A_PO\",\"p_acceptance_date\":\"2026-09-08\",\"p_lines\":[{\"boq_item_id\":\"$A_PO\",\"quantity\":1}]}")
else skip "prepare_subcontract_acceptance (purchase_orders)"; fi
if [ -n "$A_PROC" ] && [ "$A_PROC" != null ]; then
  c=$(rpc capture_subcontract_vendor_invoice "{\"p_procurement_id\":\"$A_PROC\",\"p_status\":\"Received\",\"p_invoice_date\":\"2026-09-08\",\"p_lines\":[{\"boq_item_id\":\"$A_PROC\",\"quantity\":1,\"rate\":1}]}")
else skip "capture_subcontract_vendor_invoice (procurements)"; fi
if [ -n "$A_PI" ] && [ "$A_PI" != null ]; then
  c=$(rpc attribute_subcontract_bill_lines "{\"p_invoice_id\":\"$A_PI\",\"p_lines\":[{\"boq_item_id\":\"$A_PI\",\"quantity\":1,\"rate\":1}]}")
  c=$(rpc void_subcontract_bill "{\"p_invoice_id\":\"$A_PI\",\"p_reason\":\"probe\"}")
else skip "attribute_subcontract_bill_lines (procurement_invoices)"; skip "void_subcontract_bill (procurement_invoices)"; fi
A_VAR=$(jq -r '.[]|select(.table=="po_variations")|.id' "$A_ROWS_JSON")
A_BOQ=$(jq -r '.[]|select(.table=="boq_items")|.id' "$A_ROWS_JSON")
if [ -n "$A_PO" ] && [ "$A_PO" != null ] && [ -n "$A_BOQ" ] && [ "$A_BOQ" != null ]; then
  c=$(rpc request_po_variation "{\"p_po_id\":\"$A_PO\",\"p_origin\":\"pre_work\",\"p_lines\":[{\"boq_item_id\":\"$A_BOQ\",\"additional_quantity\":1}],\"p_reason\":\"probe\"}")
else skip "request_po_variation (purchase_orders, boq_items)"; fi
if [ -n "$A_VAR" ] && [ "$A_VAR" != null ]; then
  c=$(rpc decide_po_variation "{\"p_id\":\"$A_VAR\",\"p_approve\":true}")
  c=$(rpc issue_po_revision "{\"p_variation_id\":\"$A_VAR\"}")
  c=$(rpc link_po_variation "{\"p_variation_id\":\"$A_VAR\",\"p_work_order_id\":null,\"p_not_passed_reason\":\"probe\"}")
else
  skip "decide_po_variation (po_variations fixture)"
  skip "issue_po_revision (po_variations fixture)"
  skip "link_po_variation (po_variations fixture)"
fi
if [ -n "$A_SCA" ] && [ "$A_SCA" != null ]; then
  c=$(rpc confirm_subcontract_acceptance "{\"p_id\":\"$A_SCA\"}")
  c=$(rpc withdraw_subcontract_acceptance "{\"p_id\":\"$A_SCA\"}")
else
  skip "confirm_subcontract_acceptance (subcontract_acceptances fixture)"
  skip "withdraw_subcontract_acceptance (subcontract_acceptances fixture)"
fi
if [ -n "$A_ACCEPTANCE_WORK_ORDER" ] && [ -n "$A_ACCEPTANCE_LINES" ] \
  && [ "$A_ACCEPTANCE_LINES" != null ] \
  && jq -e 'type=="array" and length>0 and all(.[]; (.boq_item_id|type)=="string" and (.quantity|type)=="number" and .quantity>0)' <<< "$A_ACCEPTANCE_LINES" >/dev/null; then
  c=$(rpc prepare_work_order_acceptance "$(jq -nc --arg wo "$A_ACCEPTANCE_WORK_ORDER" --argjson lines "$A_ACCEPTANCE_LINES" '{p_work_order_id:$wo,p_acceptance_date:"2026-09-08",p_is_final:false,p_lines:$lines,p_document_id:null,p_note:null,p_acceptance_id:null}')")
else skip "prepare_work_order_acceptance (requires work_order_acceptances.work_order_id and nonempty lines fixture)"; fi
if [ -n "$A_ACCEPTANCE" ] && [ "$A_ACCEPTANCE" != null ]; then
  c=$(rpc confirm_work_order_acceptance "{\"p_id\":\"$A_ACCEPTANCE\"}")
  c=$(rpc withdraw_work_order_acceptance "{\"p_id\":\"$A_ACCEPTANCE\"}")
else
  skip "confirm_work_order_acceptance (work_order_acceptances fixture)"
  skip "withdraw_work_order_acceptance (work_order_acceptances fixture)"
fi
if [ -n "$A_PROJECT" ] && [ "$A_PROJECT" != null ] && [ -n "$A_COMPANY" ] && [ "$A_COMPANY" != null ]; then
  c=$(rpc create_native_sales_invoice "{\"p_project_id\":\"$A_PROJECT\",\"p_customer_id\":\"$A_COMPANY\",\"p_lines\":[{\"description\":\"probe\",\"qty\":1,\"rate\":1}],\"p_work_order_id\":null}")
fi
if [ -n "$A_SI" ] && [ "$A_SI" != null ]; then
  c=$(rpc transition_native_sales_invoice "{\"p_id\":\"$A_SI\",\"p_to\":\"Cancelled\"}")
  c=$(rpc record_native_receipt "{\"p_sales_invoice_id\":\"$A_SI\",\"p_amount\":1,\"p_received_amount\":1,\"p_withheld_amount\":0,\"p_date\":\"2026-09-08\"}")
else skip "transition_native_sales_invoice (sales_invoices)"; skip "record_native_receipt (sales_invoices)"; fi
if [ -n "$A_SI" ] && [ "$A_SI" != null ] && [ -n "$A_COMPANY" ] && [ "$A_COMPANY" != null ]; then
  c=$(rpc record_native_on_account_receipt "{\"p_customer_id\":\"$A_COMPANY\",\"p_amount\":1,\"p_received_amount\":1,\"p_withheld_amount\":0,\"p_date\":\"2026-09-08\",\"p_receipt_id\":\"b0000000-0000-4000-8000-0000000000ab\"}")
  c=$(rpc apply_native_receipt "{\"p_receipt_id\":\"b0000000-0000-4000-8000-0000000000ab\",\"p_allocations\":[{\"invoice_id\":\"$A_SI\",\"amount\":1}],\"p_request_id\":\"b0000000-0000-4000-8000-0000000000ac\"}")
else skip "record_native_on_account_receipt (companies/sales_invoices)"; skip "apply_native_receipt (companies/sales_invoices)"; fi
A_ALLOC=$(jq -r '.[]|select(.table=="incoming_payment_allocations")|.id' "$A_ROWS_JSON")
if [ -n "$A_ALLOC" ] && [ "$A_ALLOC" != null ]; then c=$(rpc unapply_native_allocation "{\"p_allocation_id\":\"$A_ALLOC\"}"); else skip "unapply_native_allocation (incoming_payment_allocations)"; fi
A_RECEIPT=$(jq -r '.[]|select(.table=="incoming_payments")|.id' "$A_ROWS_JSON")
if [ -n "$A_RECEIPT" ] && [ "$A_RECEIPT" != null ]; then c=$(rpc cancel_native_receipt "{\"p_receipt_id\":\"$A_RECEIPT\"}"); else skip "cancel_native_receipt (incoming_payments)"; fi
for target in "set_sales_invoice_efaktur:A_SI:p_si_id" "set_procurement_invoice_efaktur:A_PI:p_invoice_id"; do fn=${target%%:*}; rest=${target#*:}; id=${rest%%:*}; arg=${rest#*:}; value=${!id}; if [ -n "$value" ] && [ "$value" != null ]; then c=$(rpc "$fn" "{\"$arg\":\"$value\",\"p_efaktur_number\":\"123.456\",\"p_efaktur_date\":\"2026-09-08\"}"); else skip "$fn ($id)"; fi; done
if [ -n "$A_COMPANY" ] && [ "$A_COMPANY" != null ]; then c=$(rpc set_vendor_tax_defaults "{\"p_company_id\":\"$A_COMPANY\",\"p_vat_rate\":0,\"p_pph_type\":null,\"p_pph_rate\":null}"); else skip "set_vendor_tax_defaults (companies)"; fi
if [ -n "$A_COMPANY" ] && [ "$A_COMPANY" != null ]; then c=$(rpc set_vendor_supply_status "{\"p_company_id\":\"$A_COMPANY\",\"p_status\":\"active\",\"p_reason\":null}"); else skip "set_vendor_supply_status (companies)"; fi
if [ -n "$A_VENDOR_BILL" ] && [ "$A_VENDOR_BILL" != null ] && [ -n "$A_COMPANY" ] && [ "$A_COMPANY" != null ]; then
  c=$(rpc record_vendor_withholding_slip "{\"p_slip_id\":\"b0000000-0000-4000-8000-0000000000aa\",\"p_vendor_id\":\"$A_COMPANY\",\"p_slip_number\":\"PROBE-B\",\"p_slip_date\":\"2026-09-08\",\"p_tax_period\":\"2026-09-01\",\"p_pph_type\":\"pph23\",\"p_tax_base\":1,\"p_withheld_amount\":1,\"p_invoice_ids\":[\"$A_VENDOR_BILL\"],\"p_declared_invoice_ids\":[]}")
else skip "record_vendor_withholding_slip (procurement_invoices/companies)"; fi
if [ -n "$A_SLIP" ] && [ "$A_SLIP" != null ]; then
  c=$(rpc correct_vendor_withholding_slip "{\"p_slip_id\":\"$A_SLIP\",\"p_expected_revision\":1,\"p_slip_number\":\"123\",\"p_slip_date\":\"2026-09-08\",\"p_tax_period\":\"2026-09-01\",\"p_reason\":\"probe\"}")
  c=$(rpc void_vendor_withholding_slip "{\"p_slip_id\":\"$A_SLIP\",\"p_expected_revision\":1,\"p_reason\":\"probe\"}")
else skip "correct_vendor_withholding_slip (vendor_withholding_slips)"; skip "void_vendor_withholding_slip (vendor_withholding_slips)"; fi
if [ -n "$A_CLAIM" ] && [ "$A_CLAIM" != null ]; then c=$(rpc record_expense_advance_return "{\"p_id\":\"$A_CLAIM\",\"p_amount\":0.01,\"p_reference\":\"probe\"}"); else skip "record_expense_advance_return (expense_claims)"; fi
if [ -n "$A_BUDGET" ] && [ "$A_BUDGET" != null ]; then
  c=$(rpc switch_budget_draft_mode "{\"p_version\":\"$A_BUDGET\",\"p_target_mode\":\"whole_project\",\"p_expected_lines\":[],\"p_assignments\":[]}")
  c=$(rpc get_budget_distribution_snapshot "{\"p_version_id\":\"$A_BUDGET\"}")
  c=$(rpc budget_distribution_gaps "{\"p_version\":\"$A_BUDGET\"}")
  c=$(rpc save_budget_distribution "{\"p_version\":\"$A_BUDGET\",\"p_method\":\"by_days\",\"p_inputs\":{},\"p_basis\":{},\"p_rows\":[]}")
  c=$(rpc activate_budget_version "{\"version_id\":\"$A_BUDGET\"}")
  c=$(rpc return_budget_version "{\"version_id\":\"$A_BUDGET\",\"reason\":\"probe\"}")
  c=$(rpc resubmit_budget_version "{\"version_id\":\"$A_BUDGET\"}")
else
  skip "switch_budget_draft_mode (budget_versions)"
  skip "get_budget_distribution_snapshot (budget_versions)"
  skip "budget_distribution_gaps (budget_versions)"
  skip "save_budget_distribution (budget_versions)"
  skip "activate_budget_version (budget_versions)"
  skip "return_budget_version (budget_versions)"
  skip "resubmit_budget_version (budget_versions)"
fi
if [ -n "$A_PROJECT" ] && [ "$A_PROJECT" != null ]; then c=$(rpc get_budget_comparison "{\"p_project_id\":\"$A_PROJECT\"}"); else skip "get_budget_comparison (projects)"; fi
A_IMPREST_FLOAT=$(jq -r '.[]|select(.table=="imprest_floats")|.id' "$A_ROWS_JSON")
A_IMPREST_CHANGE=$(jq -r '.[]|select(.table=="imprest_float_changes")|.id' "$A_ROWS_JSON")
A_IMPREST_PLAN=$(jq -r '.[]|select(.table=="imprest_plans")|.id' "$A_ROWS_JSON")
if [ -n "$A_PROJECT" ] && [ "$A_PROJECT" != null ]; then c=$(rpc establish_imprest_float "{\"p_project\":\"$A_PROJECT\",\"p_custodian\":\"b0000000-0000-4000-8000-0000000000aa\",\"p_amount\":1}"); else skip "establish_imprest_float (projects)"; fi
if [ -n "$A_IMPREST_FLOAT" ] && [ "$A_IMPREST_FLOAT" != null ]; then c=$(rpc propose_imprest_float_amount "{\"p_float\":\"$A_IMPREST_FLOAT\",\"p_amount\":1}"); else skip "propose_imprest_float_amount (imprest_floats)"; fi
if [ -n "$A_IMPREST_CHANGE" ] && [ "$A_IMPREST_CHANGE" != null ]; then c=$(rpc decide_imprest_float_change "{\"p_change\":\"$A_IMPREST_CHANGE\",\"p_approve\":false}"); else skip "decide_imprest_float_change (imprest_float_changes)"; fi
if [ -n "$A_IMPREST_PLAN" ] && [ "$A_IMPREST_PLAN" != null ]; then c=$(rpc transition_imprest_plan "{\"p_id\":\"$A_IMPREST_PLAN\",\"p_to\":\"Cancelled\"}"); else skip "transition_imprest_plan (imprest_plans)"; fi
# Counts are append-only, so a write that slipped through could never be removed: probe with an invalid amount. The org
# check runs first (P0002); a regression reaches the amount check instead (P0001) and fails the run without writing a row.
if [ -n "$A_IMPREST_FLOAT" ] && [ "$A_IMPREST_FLOAT" != null ]; then c=$(rpc record_imprest_count "{\"p_float\":\"$A_IMPREST_FLOAT\",\"p_counted\":-1,\"p_note\":\"probe\"}"); else skip "record_imprest_count (imprest_floats)"; fi
if [ -n "$A_PROJECT" ] && [ "$A_PROJECT" != null ]; then c=$(rpc imprest_float_choices "{\"p_project\":\"$A_PROJECT\"}"); else skip "imprest_float_choices (projects)"; fi
A_BUDGET_LINE=$(jq -r '.[]|select(.table=="budget_line_items")|.id' "$A_ROWS_JSON")
if [ -n "$A_BUDGET_LINE" ] && [ "$A_BUDGET_LINE" != null ]; then c=$(rpc recategorise_budget_lines "{\"p_line_ids\":[\"$A_BUDGET_LINE\"],\"p_category\":\"Vehicle\"}"); else skip "recategorise_budget_lines (budget_line_items)"; fi
checks=$(wc -l < "$_work/checks" | tr -d ' ')
leaks=$(wc -l < "$_work/leaks" | tr -d ' ')
errors=$(wc -l < "$_work/errors" | tr -d ' ')
skipped=$(wc -l < "$_work/skips" | tr -d ' ')
inserts=$(wc -l < "$_work/inserts" | tr -d ' ')
deletes=$(wc -l < "$_work/deletes" | tr -d ' ')
say "=== checks: $checks  leaks: $leaks  probe_errors: $errors  skipped: $skipped  inserts: $inserts  deletes: $deletes"
[ "$errors" = 0 ] || exit 4
[ "$leaks" = 0 ] || exit 1
[ "${STRICT:-1}" != 1 ] || [ "$skipped" = 0 ] || exit 3
exit 0
