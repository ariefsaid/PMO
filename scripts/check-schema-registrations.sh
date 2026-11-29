#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
if [[ "${PMO_DB_LOCK_HELD:-}" == 1 ]]; then
  node "$repo/scripts/check-schema-registrations.mjs" "$@"
  if [[ $# == 0 ]]; then node "$repo/scripts/gen-assistant-catalog.mjs" --check-db; fi
  exit 0
fi
exec "$repo/scripts/with-db-lock.sh" "$0" "$@"
