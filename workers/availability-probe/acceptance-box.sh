#!/usr/bin/env bash
# acceptance-box.sh — AC-11 live proof for the availability probe (#3306) ON THE TEST BOX.
# Never run on the Mac: it builds, boots the stack and serves functions.
#
# Usage (from the repo root, after pushing the branch):
#   ~/.local/bin/pmo-test-box feat/1202-ph-availability-probe run \
#     scripts/with-db-lock.sh bash workers/availability-probe/acceptance-box.sh
#
# What it does, in ONE db-lock hold:
#   1. boots the local stack if down; `supabase db reset` (this branch's migrations + seed)
#   2. creates a DEDICATED probe identity in the local DB (auth.users + profiles, role
#      'Engineer' = least-privilege of the five; local-only throwaway credential, never a
#      production secret)
#   3. builds the SPA and serves it (vite preview) — the real frontend surface
#   4. serves the edge functions (scripts/serve-functions.sh, health fn included)
#   5. runs workers/availability-probe/probe-local.ts: the real probe path against the real
#      stack, with a local capture receiver standing in for PostHog (no real project touched)
set -euo pipefail
cd "$(dirname "$0")/../.."   # repo root (the box checkout)

echo "== [1/5] stack up + db state (reset only when needed; box slots are shared) =="
supabase status >/dev/null 2>&1 || supabase start >/dev/null
DB_CONTAINER="${PMO_E2E_DB_CONTAINER:-supabase_db_pmo-portal}"
PROBE_EMAIL='availability-probe@acme.test'
PROBE_PASSWORD='probe-local-throwaway'   # local-only; the box DB is rebuilt by every reset
PROBE_ID='00000000-0000-0000-0000-00000000be11'
seed_count() {
  docker exec "$DB_CONTAINER" psql -U postgres -d postgres -XAtc \
    "select count(*) from public.organizations where id = '00000000-0000-0000-0000-000000000001'" 2>/dev/null || true
}
probe_exists() {
  docker exec "$DB_CONTAINER" psql -U postgres -d postgres -XAtc \
    "select count(*) from public.profiles where id = '${PROBE_ID}'" 2>/dev/null || true
}
if [ "${PROBE_FORCE_RESET:-0}" = "1" ] || [ "$(seed_count)" != "1" ] || [ "$(probe_exists)" != "1" ]; then
  echo "== db reset (branch migrations + seed) =="
  supabase db reset >/dev/null
else
  echo "== db state ok (seed org + probe identity present); reset skipped (PROBE_FORCE_RESET=1 forces) =="
fi
echo "== db ready =="

echo "== [2/5] probe identity ($DB_CONTAINER) =="
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 -q <<SQL
insert into auth.users
  (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
   raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
   confirmation_token, recovery_token, email_change, email_change_token_new,
   email_change_token_current, reauthentication_token)
values
  ('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-00000000be11',
   'authenticated','authenticated','${PROBE_EMAIL}',
   crypt('${PROBE_PASSWORD}', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(),
   '', '', '', '', '', '')
on conflict (id) do update set encrypted_password = crypt('${PROBE_PASSWORD}', gen_salt('bf'));

insert into public.profiles (id, org_id, full_name, email, role)
values ('${PROBE_ID}', '00000000-0000-0000-0000-000000000001',
        'Availability Probe (synthetic)', '${PROBE_EMAIL}', 'Engineer')
on conflict (id) do update set role = 'Engineer';

select 'probe identity ready: ' || email || ' role=' || role::text from public.profiles where id = '${PROBE_ID}';
SQL

echo "== [3/5] build + serve the SPA =="
if [ ! -f pmo-portal/dist/index.html ]; then
  (cd pmo-portal && npm run build >/dev/null 2>&1)
fi
PROJECT_ID="$(grep '^project_id' supabase/config.toml | sed 's/.*= *"\([^"]*\)".*/\1/')"
VITE_PID=""
cleanup() {
  [ -n "$VITE_PID" ] && kill -- -"$VITE_PID" 2>/dev/null || true
  # Scoped to THIS slot's runtime container only (other slots' containers belong to other runs).
  docker rm -f "supabase_edge_runtime_${PROJECT_ID}" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM
(cd pmo-portal && set -m; npx vite preview --port 4177 --strictPort >/tmp/probe-spa.log 2>&1 & echo $! > /tmp/probe-spa.pid)
VITE_PID="$(cat /tmp/probe-spa.pid)"
for i in $(seq 1 30); do curl -sf http://127.0.0.1:4177/ >/dev/null && break || sleep 1; done
curl -sf http://127.0.0.1:4177/ | grep -q 'id="root"' || { echo "FAIL probe-acceptance: SPA not serving the marker"; exit 1; }
echo "== SPA serving on 127.0.0.1:4177 =="

echo "== [4/5] serve edge functions + [5/5] run the probe =="
eval "$(supabase status -o env)"
export FRONTEND_URL="http://127.0.0.1:4177"
export SUPABASE_URL="${API_URL}"
export SUPABASE_ANON_KEY="${ANON_KEY}"
export PROBE_EMAIL PROBE_PASSWORD
export PROBE_LOCATION="test-box"
export PROBE_ENVIRONMENT="box"
# serve-functions.sh starts `supabase functions serve`, waits for /functions/v1/health, runs the
# given command, then tears the runtime down — all inside the db-lock hold of this script.
scripts/serve-functions.sh -- node --experimental-strip-types workers/availability-probe/probe-local.ts
