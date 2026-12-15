#!/usr/bin/env bash
# Ship a release tag's frontend to production, wait until the live site serves it, then run the
# hosted-grant sweep (docs/environments.md, "After every prod push").
#
#   OWNER_OK="<the owner's words naming production>" scripts/ship-prod.sh v0.51.2
#   scripts/ship-prod.sh --sweep-only
#
# A release with migrations or function changes runs scripts/db-push-prod.sh and the function deploy first
# (back to front). The pre-push hook still checks OWNER_OK. The tenant probes need their own inputs:
# scripts/post-deploy-probes.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
SITE="${SITE:-https://pmo-bfb.pages.dev}"

# Every public SECURITY DEFINER function that anon or authenticated may run, one per line.
SWEEP_SQL="select r || ' ' || p.oid::regprocedure from pg_proc p cross join (values ('anon'), ('authenticated')) v(r)
where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype <> 'trigger'::regtype
  and has_function_privilege(r, p.oid, 'EXECUTE') order by 1;"

sweep() {
  local release="$1" expected applied snapshot prod grants extra
  expected="$(git ls-tree --name-only "$release:supabase/migrations" |
    sed -En 's/^([0-9]+)_(.+)\.sql$/\1|\2/p' | sort)"
  # Read migrations and grants together while the shared local database is locked.
  snapshot="$(scripts/with-db-lock.sh docker exec -i "${SUPABASE_DB_CONTAINER:-supabase_db_pmo-portal}" \
    psql -U postgres -d postgres -XqAt -v ON_ERROR_STOP=1 \
    -c "select 'migration '||version||'|'||name from supabase_migrations.schema_migrations; $SWEEP_SQL")"
  applied="$(sed -n 's/^migration //p' <<<"$snapshot" | sort)"
  if [ -z "$expected" ] || [ "$applied" != "$expected" ]; then
    echo "grant sweep: local migrations must match the release" >&2
    return 1
  fi
  grants="$(awk '/^(anon|authenticated) /' <<<"$snapshot" | sort)"
  prod="$(printf '\\pset tuples_only on\n\\pset format unaligned\n%s\n' "$SWEEP_SQL" |
    scripts/prod-read.sh | awk '/^(anon|authenticated) /' | sort)"
  # Hosted Supabase grants EXECUTE by default. Report grants exclusive to the hosted database.
  extra="$(comm -23 <(printf '%s\n' "$prod" | sed '/^$/d') <(printf '%s\n' "$grants" | sed '/^$/d'))"
  echo "grant sweep: production $(awk 'NF {n++} END {print n+0}' <<<"$prod") grants, local $(awk 'NF {n++} END {print n+0}' <<<"$grants")"
  echo "anon may run: $(sed -n 's/^anon //p' <<<"$prod" | tr '\n' ' ')"
  if [ -n "$extra" ]; then
    echo "✗ only production grants these (probe each with the anon key, then revoke in a migration):"
    printf '  %s\n' "$extra"
    return 1
  fi
  echo "✓ production grants nothing that local does not (local must be at this release's migrations)"
}

if [ "${1:-}" = "--sweep-only" ]; then sweep HEAD; exit; fi
[ -n "${OWNER_OK:-}" ] || { echo "OWNER_OK is required to deploy a tag" >&2; exit 1; }
tag="${1:?usage: OWNER_OK=\"...\" scripts/ship-prod.sh <tag> | --sweep-only}"
sha="$(git rev-parse --verify "refs/tags/$tag^{commit}")"
before="$(curl -fsS "$SITE/version.json")"
git push origin "$sha:refs/heads/production"

# The live version file names the deployed commit; a build from before that field only changes its build id.
echo "waiting for $SITE to serve ${sha:0:7}"
for _ in $(seq 80); do
  now="$(curl -fsS "$SITE/version.json?$(date +%s)" || true)"
  if grep -q "\"commit\":\"$sha\"" <<<"$now" || { ! grep -q '"commit"' <<<"$now" && [ -n "$now" ] && [ "$now" != "$before" ]; }; then
    echo "✓ live: $now"; sweep "$sha"; exit
  fi
  sleep 15
done
echo "✗ $SITE did not change in 20 minutes; check the Cloudflare Pages build" >&2
exit 1
