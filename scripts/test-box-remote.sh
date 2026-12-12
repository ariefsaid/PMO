#!/usr/bin/env bash
# Runs ON the test box; scripts/test-box.sh pipes it over ssh. Args: <branch> <kind> [args...]
# Takes the first free slot (own checkout + own Supabase stack), else waits for one.
# TEST_BOX_ALONE=1 waits for every slot and holds them all: for a run that measures time.
# Slot 1 = ~/PMO, stack pmo-portal (543xx), lock ~/run.lock. Slot k>1 = ~/slots/s<k>, stack pmo-s<k> (6k3xx).
# Wrapped in main() and called with </dev/null: bash reads this script from the ssh stdin, which stays open.
# Without both, a child (npm, vitest) can eat unparsed lines, and a prompt in `supabase db reset`
# ("Bucket ... already exists. Overwrite? [Y/n]") waits on that stdin while holding the net lock (#3384).
main() {
set -euo pipefail
b="$1"; kind="$2"; shift 2
slots=$(ls -d ~/slots/s* 2>/dev/null | wc -l); slots=$((slots + 1))
if [ "${TEST_BOX_ALONE:-}" = 1 ]; then
  # A timing run needs the CPUs to itself (7 Dec: a whole browser suite on another slot turned a
  # slow-CPU comparison red 32 times of 32). Take every slot, in order, waiting for each: two such
  # runs queue on slot 1 and cannot deadlock. Then run in slot 1.
  for k in $(seq 1 "$slots"); do
    lock=~/slot$k.lock; [ "$k" = 1 ] && lock=~/run.lock
    eval "exec $((10 + k))>\"$lock\""; flock "$((10 + k))"
  done
  k=1; echo "[test-box] alone: holding all $slots slots" >&2
else
while :; do
  for k in $(seq 1 "$slots"); do
    lock=~/slot$k.lock; [ "$k" = 1 ] && lock=~/run.lock
    exec 9>"$lock"; flock -n 9 && break 2
  done
  sleep 10
done
fi
export SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io TMPDIR=~/tmp/s$k
mkdir -p "$TMPDIR"
# Box-wide net lock (scripts/lib/net-lock.sh): ANY slot's Docker churn (stack start/stop,
# db reset) creates/destroys host veth interfaces and Chromium aborts in-flight requests on
# every interface change (net::ERR_NETWORK_CHANGED, 2 Dec: one slot's reset failed another
# slot's e2e journeys). Writers take ~/net.lock exclusive, e2e-local.sh's Playwright phase
# holds it shared for its whole duration — churn and Chrome never overlap.
export PMO_NET_LOCK="$HOME/net.lock"
if [ "$k" = 1 ]; then cd ~/PMO; else
  cd ~/slots/s$k
  export PMO_DB_LOCK=~/.pmo-db-s$k.lock PMO_E2E_DB_CONTAINER=supabase_db_pmo-s$k PMO_E2E_SUPABASE_PORT=6${k}321
fi
# Each slot owns its app ports: e2e-local.sh picks a free port at start but binds it only after the build,
# so two slots building at once both chose :3000. Slot 1 keeps :3000 (auth-email journeys need it).
export E2E_PORT="${E2E_PORT:-$((3000 + (k - 1) * 10))}" E2E_CONSENT_PORT="${E2E_CONSENT_PORT:-$((3100 + (k - 1) * 10))}"
echo "[test-box] slot $k ($(pwd))" >&2
# This run holds the slot's lock, so anything still listening on the slot's app ports is an orphan
# of a stopped run (7 Dec: a left-over preview server failed the next run after its 23-minute db step).
for port in "$E2E_PORT" "$E2E_CONSENT_PORT"; do fuser -k "$port/tcp" >/dev/null 2>&1 || true; done
git fetch -q origin "$b"
git checkout -q -f --detach FETCH_HEAD
git clean -qfd -e node_modules -e .env.local
rm -rf .tsbuild  # gitignored TypeScript build cache: another branch's state would leak into tsc -b
if [ "$k" != 1 ]; then
  sed -i -e "s/^project_id = .*/project_id = \"pmo-s$k\"/" -e "s/= 543\([0-9][0-9]\)/= 6${k}3\1/" supabase/config.toml
fi
# AC-CTM-017 + #3415: every slot's auth names THAT slot's own app origin, over https — the box
# serves the built app over TLS so `vite preview` speaks HTTP/2 like production, and GoTrue's
# OAuth consent redirect falls back to site_url, so an http/:3000 origin would send the browser
# where nothing runs. Slot 1 needs the rewrite too (its app is https on :3000 there); the Mac's
# local stack keeps the committed config and its http dev server.
scripts/lib/slot-auth-config.sh supabase/config.toml "$E2E_PORT"
# A leftover stack renders its auth env at start, and the db reset below does not re-render
# GoTrue — so a running auth container still carrying the old origin must be restarted. ONLY
# this slot's stack (own project_id/compose project); the other slots are untouched. The lean
# starter takes the box-wide net lock itself. A fresh (down) stack renders the rewritten config
# at its own start, so nothing to do there.
auth_container="supabase_auth_pmo-s$k"
if [ "$k" = 1 ]; then auth_container="supabase_auth_pmo-portal"; fi
if supabase status >/dev/null 2>&1 && \
   ! docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$auth_container" 2>/dev/null | grep -qx "GOTRUE_SITE_URL=https://127.0.0.1:$E2E_PORT"; then
  echo "[test-box] slot $k: running auth predates the site-URL rewrite - restarting this slot's stack" >&2
  scripts/supabase-start-lean.sh
fi
# npm ci wipes node_modules (minutes on a loaded box): only when the lockfile changed.
h=$(sha1sum pmo-portal/package-lock.json | cut -c1-40)
[ "$(cat pmo-portal/node_modules/.lock-sha 2>/dev/null)" = "$h" ] ||
  { (cd pmo-portal && npm ci --no-audit --no-fund --silent) && echo "$h" > pmo-portal/node_modules/.lock-sha; }
case "$kind" in
  unit) cd pmo-portal && npx vitest run "$@" ;;
  db)   scripts/with-db-lock.sh bash -o pipefail -c 'scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -3 && node scripts/anon-definer-inventory.mjs && supabase test db "$@" 2>&1 | tail -60' _ "$@" ;;
  # Built app by default, as CI runs it: a cold dev server's first compile missed a 30 s setup timeout (1 Dec).
  e2e)  E2E_SERVER="${E2E_SERVER:-build}" E2E_WORKERS="${E2E_WORKERS:-4}" scripts/e2e-local.sh --reset "$@" ;;
  run)  "$@" ;;
  *)    echo "unknown kind: $kind (unit|db|e2e|run)" >&2; exit 2 ;;
esac
}
main "$@" </dev/null
