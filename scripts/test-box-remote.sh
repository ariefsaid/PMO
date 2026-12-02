#!/usr/bin/env bash
# Runs ON the test box; scripts/test-box.sh pipes it over ssh. Args: <branch> <kind> [args...]
# Takes the first free slot (own checkout + own Supabase stack), else waits for one.
# Slot 1 = ~/PMO, stack pmo-portal (543xx), lock ~/run.lock. Slot k>1 = ~/slots/s<k>, stack pmo-s<k> (6k3xx).
# Wrapped in main(): bash reads this from stdin, so a child (npm, vitest) could eat unparsed lines.
main() {
set -euo pipefail
b="$1"; kind="$2"; shift 2
slots=$(ls -d ~/slots/s* 2>/dev/null | wc -l); slots=$((slots + 1))
while :; do
  for k in $(seq 1 "$slots"); do
    lock=~/slot$k.lock; [ "$k" = 1 ] && lock=~/run.lock
    exec 9>"$lock"; flock -n 9 && break 2
  done
  sleep 10
done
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
git fetch -q origin "$b"
git checkout -q -f --detach FETCH_HEAD
git clean -qfd -e node_modules -e .env.local
rm -rf .tsbuild  # gitignored TypeScript build cache: another branch's state would leak into tsc -b
[ "$k" = 1 ] || sed -i -e "s/^project_id = .*/project_id = \"pmo-s$k\"/" -e "s/= 543\([0-9][0-9]\)/= 6${k}3\1/" supabase/config.toml
# npm ci wipes node_modules (minutes on a loaded box): only when the lockfile changed.
h=$(sha1sum pmo-portal/package-lock.json | cut -c1-40)
[ "$(cat pmo-portal/node_modules/.lock-sha 2>/dev/null)" = "$h" ] ||
  { (cd pmo-portal && npm ci --no-audit --no-fund --silent) && echo "$h" > pmo-portal/node_modules/.lock-sha; }
case "$kind" in
  unit) cd pmo-portal && npx vitest run "$@" ;;
  db)   scripts/with-db-lock.sh bash -o pipefail -c 'scripts/lib/net-lock.sh x supabase db reset 2>&1 | tail -3 && supabase test db "$@" 2>&1 | tail -60' _ "$@" ;;
  # Built app by default, as CI runs it: a cold dev server's first compile missed a 30 s setup timeout (1 Dec).
  e2e)  E2E_SERVER="${E2E_SERVER:-build}" E2E_WORKERS="${E2E_WORKERS:-4}" scripts/e2e-local.sh --reset "$@" ;;
  run)  "$@" ;;
  *)    echo "unknown kind: $kind (unit|db|e2e|run)" >&2; exit 2 ;;
esac
}
main "$@"
